const SUPABASE_URL = "https://mckdrmiixvuhplcoewqb.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_QM8HB14Ze8CXzwRHK0CpWg_ogEL3AFk";
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

const byId = (id) => document.getElementById(id);
const patientHospital = byId("patientHospital");
const patientDepartment = byId("patientDepartment");
const staffService = byId("staffService");
let currentUser;
let currentRole;
let refreshTimer;

function localDateKey() {
  return new Date().toISOString().slice(0, 10);
}

function setMessage(element, text, type = "") {
  element.textContent = text;
  element.className = `queue-message ${type}`.trim();
}

function showError(error, element = byId("globalMessage")) {
  console.error(error);
  setMessage(element, error.message || "Something went wrong. Please try again.", "error");
}

function addOption(select, value, label) {
  const option = document.createElement("option");
  option.value = value;
  option.textContent = label;
  select.append(option);
}

function tokenMarkup(token, staffView = false) {
  const item = document.createElement("article");
  item.className = "token-item";

  const info = document.createElement("div");
  const number = document.createElement("div");
  number.className = "token-number";
  number.textContent = `Token #${String(token.token_number).padStart(3, "0")}`;
  const detail = document.createElement("div");
  detail.className = "token-detail";

  if (staffView) {
    detail.textContent = `${token.patient_name || "Walk-in patient"}${token.patient_phone ? ` · ${token.patient_phone}` : ""}`;
  } else {
    const wait = Number(token.estimated_wait_minutes) > 0
      ? ` · estimated wait ${token.estimated_wait_minutes} min`
      : " · estimated wait: your turn is approaching";
    detail.textContent = `${token.departments?.name || "Hospital service"}${wait}`;
  }
  info.append(number, detail);

  const state = document.createElement("span");
  state.className = `token-state ${token.status}`;
  state.textContent = token.status;
  item.append(info, state);

  if (staffView) {
    const actions = document.createElement("div");
    actions.className = "token-actions";
    if (token.status === "waiting") {
      actions.append(makeActionButton("Call patient", token.id, "called"));
    } else if (token.status === "called") {
      actions.append(
        makeActionButton("Complete", token.id, "completed"),
        makeActionButton("Skip", token.id, "skipped")
      );
    }
    if (actions.childElementCount) item.append(actions);
  }

  return item;
}

function makeActionButton(label, tokenId, action) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.addEventListener("click", () => updateToken(tokenId, action));
  return button;
}

async function loadDepartments(hospitalId, select, includePlaceholder = true) {
  select.replaceChildren();
  if (includePlaceholder) addOption(select, "", "Choose a service");
  select.disabled = true;
  if (!hospitalId) return [];

  const { data, error } = await supabaseClient
    .from("departments")
    .select("id, name, average_consultation_minutes")
    .eq("hospital_id", hospitalId)
    .eq("active", true)
    .order("name");
  if (error) throw error;

  for (const department of data) {
    addOption(select, department.id, `${department.name} · about ${department.average_consultation_minutes} min per visit`);
  }
  select.disabled = data.length === 0;
  return data;
}

async function loadPatientHospitals() {
  const { data: hospitals, error } = await supabaseClient
    .from("hospitals")
    .select("id, name, city")
    .eq("active", true)
    .order("name");
  if (error) throw error;

  patientHospital.replaceChildren();
  addOption(patientHospital, "", "Choose a hospital");
  for (const hospital of hospitals) {
    addOption(patientHospital, hospital.id, hospital.city ? `${hospital.name} · ${hospital.city}` : hospital.name);
  }
  if (hospitals.length) {
    patientHospital.value = hospitals[0].id;
    await loadDepartments(patientHospital.value, patientDepartment);
  } else {
    byId("setupNotice").hidden = false;
  }
}

async function loadStaffServices() {
  const { data: memberships, error } = await supabaseClient
    .from("hospital_members")
    .select("hospital_id, member_role, hospitals(id, name)")
    .eq("user_id", currentUser.id)
    .in("member_role", ["staff", "admin"]);
  if (error) throw error;

  const hospitalMap = new Map();
  for (const membership of memberships) {
    const hospital = membership.hospitals;
    if (hospital) hospitalMap.set(hospital.id, hospital.name);
  }

  staffService.replaceChildren();
  const services = [];
  for (const [hospitalId, hospitalName] of hospitalMap) {
    const { data: departments, error: departmentError } = await supabaseClient
      .from("departments")
      .select("id, name")
      .eq("hospital_id", hospitalId)
      .eq("active", true)
      .order("name");
    if (departmentError) throw departmentError;
    for (const department of departments) {
      services.push({ id: department.id, label: `${hospitalName} · ${department.name}` });
    }
  }

  addOption(staffService, "", services.length ? "Choose a service" : "No assigned hospital services");
  for (const service of services) addOption(staffService, service.id, service.label);
  staffService.disabled = services.length === 0;
  if (services.length) {
    staffService.value = services[0].id;
    await refreshStaffQueue();
  } else {
    byId("staffQueue").innerHTML = "";
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "Your account has no assigned hospital services. Ask an administrator to provision your staff access.";
    byId("staffQueue").append(empty);
  }
}

async function refreshPatientTokens() {
  const { data, error } = await supabaseClient
    .from("queue_tokens")
    .select("id, department_id, token_number, status, estimated_wait_minutes, departments(name)")
    .eq("patient_id", currentUser.id)
    .eq("queue_date", localDateKey())
    .order("created_at", { ascending: false });
  if (error) throw error;

  const list = byId("patientTokens");
  list.replaceChildren();
  if (!data.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "No tokens today. Choose a hospital service to join a queue.";
    list.append(empty);
    return;
  }
  for (const token of data) list.append(tokenMarkup(token));
}

async function refreshStaffQueue() {
  const departmentId = staffService.value;
  const list = byId("staffQueue");
  list.replaceChildren();
  if (!departmentId) return;

  const { data, error } = await supabaseClient
    .from("queue_tokens")
    .select("id, token_number, status, patient_name, patient_phone, created_at")
    .eq("department_id", departmentId)
    .eq("queue_date", localDateKey())
    .in("status", ["waiting", "called"])
    .order("token_number");
  if (error) throw error;

  if (!data.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "No patients are waiting for this service right now.";
    list.append(empty);
    return;
  }
  for (const token of data) list.append(tokenMarkup(token, true));
}

async function updateToken(tokenId, action) {
  const message = byId("staffMessage");
  setMessage(message, "");
  try {
    const { error } = await supabaseClient.rpc("update_queue_token", {
      p_token_id: tokenId,
      p_action: action
    });
    if (error) throw error;
    setMessage(message, `Token marked ${action}.`, "success");
    await refreshStaffQueue();
  } catch (error) {
    showError(error, message);
  }
}

async function initializeDashboard() {
  const { data: sessionData, error: sessionError } = await supabaseClient.auth.getSession();
  if (sessionError) throw sessionError;
  if (!sessionData.session) {
    window.location.href = "login.html";
    return;
  }

  currentUser = sessionData.session.user;
  byId("accountEmail").textContent = currentUser.email || "";
  const { data: profile, error: profileError } = await supabaseClient
    .from("profiles")
    .select("display_name, account_role")
    .eq("id", currentUser.id)
    .maybeSingle();
  if (profileError) throw profileError;
  if (!profile || !["patient", "staff", "admin"].includes(profile.account_role)) {
    throw new Error("Your SajiloCare profile is not configured. Please contact the site administrator.");
  }

  currentRole = profile.account_role;
  const displayName = profile.display_name || currentUser.user_metadata?.full_name || currentUser.email?.split("@")[0] || "there";
  byId("welcomeName").textContent = `Welcome, ${displayName}`;
  byId("roleLabel").textContent = `${currentRole} account`;
  byId("roleLabel").hidden = false;

  if (currentRole === "patient") {
    byId("welcomeCopy").textContent = "Request a token before your visit and keep track of your place in the queue.";
    byId("patientArea").hidden = false;
    await loadPatientHospitals();
    await refreshPatientTokens();
  } else {
    byId("welcomeCopy").textContent = currentRole === "admin"
      ? "Oversee your hospital queue and support the care team."
      : "Manage today's queue and register patients who arrive in person.";
    byId("staffArea").hidden = false;
    if (currentRole === "admin") byId("adminArea").hidden = false;
    await loadStaffServices();
  }

  refreshTimer = window.setInterval(async () => {
    try {
      if (currentRole === "patient") await refreshPatientTokens();
      else await refreshStaffQueue();
    } catch (error) {
      showError(error, currentRole === "patient" ? byId("patientMessage") : byId("staffMessage"));
    }
  }, 20000);
}

patientHospital.addEventListener("change", async () => {
  try {
    await loadDepartments(patientHospital.value, patientDepartment);
  } catch (error) {
    showError(error, byId("patientMessage"));
  }
});

staffService.addEventListener("change", async () => {
  try {
    await refreshStaffQueue();
  } catch (error) {
    showError(error, byId("staffMessage"));
  }
});

byId("requestTokenForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = byId("requestTokenButton");
  const message = byId("patientMessage");
  if (!patientDepartment.value) {
    setMessage(message, "Choose an available hospital service first.", "error");
    return;
  }
  button.disabled = true;
  setMessage(message, "Requesting your token…");
  try {
    const { data, error } = await supabaseClient.rpc("request_queue_token", {
      p_department_id: patientDepartment.value
    });
    if (error) throw error;
    const token = Array.isArray(data) ? data[0] : data;
    if (!token?.token_number) throw new Error("The queue service did not return a token. Please try again.");
    setMessage(message, `Your token is #${String(token.token_number).padStart(3, "0")}. Please check the dashboard for updates.`, "success");
    await refreshPatientTokens();
  } catch (error) {
    showError(error, message);
  } finally {
    button.disabled = false;
  }
});

byId("walkInForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = byId("walkInButton");
  const message = byId("walkInMessage");
  if (!staffService.value) {
    setMessage(message, "Choose an assigned service before adding a walk-in.", "error");
    return;
  }
  button.disabled = true;
  setMessage(message, "Adding patient to the queue…");
  try {
    const { data, error } = await supabaseClient.rpc("issue_walk_in_token", {
      p_department_id: staffService.value,
      p_patient_name: byId("walkInName").value.trim(),
      p_patient_phone: byId("walkInPhone").value.trim() || null
    });
    if (error) throw error;
    const token = Array.isArray(data) ? data[0] : data;
    if (!token?.token_number) throw new Error("The queue service did not return a token. Please try again.");
    setMessage(message, `Walk-in added with token #${String(token.token_number).padStart(3, "0")}.`, "success");
    byId("walkInForm").reset();
    await refreshStaffQueue();
  } catch (error) {
    showError(error, message);
  } finally {
    button.disabled = false;
  }
});

byId("logout").addEventListener("click", async () => {
  try {
    const { error } = await supabaseClient.auth.signOut();
    if (error) throw error;
    if (refreshTimer) window.clearInterval(refreshTimer);
    window.location.href = "login.html";
  } catch (error) {
    showError(error);
  }
});

initializeDashboard().catch((error) => showError(error));
