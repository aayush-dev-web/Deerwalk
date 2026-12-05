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
let currentHospitalTimezone = "Asia/Kathmandu";
const hospitalTimezones = new Map();
const staffServiceTimezones = new Map();
const appointmentDate = byId("appointmentDate");
const appointmentTime = byId("appointmentTime");

function localDateKey() {
  return new Date().toISOString().slice(0, 10);
}

function dateKeyInTimezone(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function shiftDateKey(dateKey, days) {
  const date = new Date(`${dateKey}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function formatAppointmentDate(dateKey, time) {
  const date = new Date(`${dateKey}T00:00:00Z`);
  const dateLabel = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC"
  }).format(date);
  const [hourText, minuteText] = time.split(":");
  const hour = Number(hourText);
  const timeLabel = `${hour % 12 || 12}:${minuteText} ${hour >= 12 ? "PM" : "AM"}`;
  return `${dateLabel} · ${timeLabel}`;
}

function addEmptyState(list, text) {
  const empty = document.createElement("div");
  empty.className = "empty-state";
  empty.textContent = text;
  list.append(empty);
}

function setMessage(element, text, type = "") {
  element.textContent = text;
  element.className = `queue-message ${type}`.trim();
}

function updatePatientSummary(valueId, labelId, value, label) {
  byId(valueId).textContent = String(value);
  byId(labelId).textContent = label;
}

function getPatientViewFromHash() {
  const hashViews = {
    "#patientHome": "home",
    "#book-appointment": "booking",
    "#schedule-appointment": "appointments",
    "#myAppointments": "appointments",
    "#queue-status": "queue",
    "#patient-notifications": "notifications",
    "#hospital-directory": "hospitals"
  };
  if (hashViews[window.location.hash]) return hashViews[window.location.hash];
  const viewLinks = document.querySelectorAll("[data-patient-view-link]");
  const link = [...viewLinks].find((item) => item.hash === window.location.hash);
  return link?.dataset.patientViewLink || "home";
}

function showPatientView(viewName = getPatientViewFromHash()) {
  const viewTitles = {
    home: "Dashboard",
    booking: "Book a token",
    appointments: "Appointments",
    queue: "Queue status",
    notifications: "Notifications",
    hospitals: "Hospitals & services"
  };
  const activeView = viewTitles[viewName] ? viewName : "home";
  const isHome = activeView === "home";

  document.querySelectorAll(".patient-home-only").forEach((section) => {
    section.hidden = !isHome;
  });
  document.querySelectorAll("[data-patient-view]").forEach((section) => {
    section.hidden = section.dataset.patientView !== activeView;
  });
  byId("patientArea").hidden = isHome;
  byId("patientPageTitle").textContent = viewTitles[activeView];
  document.querySelectorAll("[data-patient-view-link]").forEach((link) => {
    const active = link.dataset.patientViewLink === activeView;
    link.classList.toggle("active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
}

function getStaffViewFromHash() {
  const hashViews = {
    "#staffHome": "home",
    "#staffQueueView": "queue",
    "#staffAppointmentsView": "appointments",
    "#registerWalkIn": "walkin"
  };
  return hashViews[window.location.hash] || "home";
}

function showStaffView(viewName = getStaffViewFromHash()) {
  const viewTitles = {
    home: "Staff dashboard",
    queue: "Queue status",
    appointments: "Appointments",
    walkin: "Book a token"
  };
  const activeView = viewTitles[viewName] ? viewName : "home";
  const isHome = activeView === "home";

  document.querySelectorAll("[data-staff-home-only]").forEach((section) => {
    section.hidden = !isHome || (section.id === "adminArea" && currentRole !== "admin");
  });
  byId("staffArea").hidden = isHome;
  byId("staffPageTitle").textContent = viewTitles[activeView];
  const servicePanel = document.querySelector("[data-staff-service-panel]");
  if (servicePanel) servicePanel.hidden = isHome;
  document.querySelectorAll("[data-staff-view]").forEach((section) => {
    section.hidden = section.dataset.staffView !== activeView;
  });
  document.querySelectorAll("[data-staff-view-link]").forEach((link) => {
    const active = link.dataset.staffViewLink === activeView;
    link.classList.toggle("active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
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

function addPatientHospital(hospital) {
  const item = document.createElement("article");
  item.className = "patient-hospital-item";

  const icon = document.createElement("span");
  icon.className = "patient-hospital-icon";
  icon.innerHTML = '<i class="fa-solid fa-hospital" aria-hidden="true"></i>';

  const details = document.createElement("div");
  details.className = "patient-hospital-details";
  const name = document.createElement("strong");
  name.textContent = hospital.name;
  const location = document.createElement("small");
  location.textContent = hospital.city || "Participating hospital";
  details.append(name, location);

  const selectButton = document.createElement("button");
  selectButton.type = "button";
  selectButton.textContent = "Select";
  selectButton.addEventListener("click", async () => {
    showPatientView("booking");
    window.location.hash = "book-appointment";
    patientHospital.value = hospital.id;
    patientHospital.dispatchEvent(new Event("change"));
    byId("book-appointment").scrollIntoView({ behavior: "smooth", block: "center" });
  });

  item.append(icon, details, selectButton);
  byId("patientHospitalList").append(item);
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

function appointmentMarkup(appointment, staffView = false) {
  const item = document.createElement("article");
  item.className = "token-item";

  const info = document.createElement("div");
  const heading = document.createElement("div");
  heading.className = "token-number";
  heading.textContent = staffView
    ? appointment.patient_name
    : appointment.departments?.name || "Hospital service";
  const detail = document.createElement("div");
  detail.className = "token-detail";
  const hospital = appointment.departments?.hospitals;
  const hospitalName = hospital?.name;
  const timeZone = hospital?.timezone || "Asia/Kathmandu";
  detail.textContent = `${formatAppointmentDate(appointment.appointment_date, appointment.appointment_time)} (${timeZone})${hospitalName ? ` · ${hospitalName}` : ""}`;
  info.append(heading, detail);

  const state = document.createElement("span");
  state.className = `token-state ${appointment.status}`;
  state.textContent = appointment.status.replaceAll("_", " ");
  item.append(info, state);

  if (appointment.status === "scheduled") {
    const button = document.createElement("button");
    button.className = "appointment-action";
    button.type = "button";
    if (staffView) {
      button.textContent = "Complete";
      button.addEventListener("click", () => updateAppointmentStatus(appointment.id, "completed"));
    } else {
      button.textContent = "Cancel";
      button.addEventListener("click", () => cancelAppointment(appointment.id));
    }
    item.append(button);

    if (staffView) {
      const noShow = document.createElement("button");
      noShow.className = "appointment-action";
      noShow.type = "button";
      noShow.textContent = "No-show";
      noShow.addEventListener("click", () => updateAppointmentStatus(appointment.id, "no_show"));
      item.append(noShow);
    }
  }
  return item;
}

function notificationMarkup(notification) {
  const item = document.createElement("article");
  item.className = `token-item notification-item${notification.read_at ? "" : " unread"}`;

  const info = document.createElement("div");
  const title = document.createElement("div");
  title.className = "token-number";
  const icon = document.createElement("i");
  icon.className = `fa-solid ${notification.type.startsWith("appointment") ? "fa-calendar-check" : "fa-bell"}`;
  icon.setAttribute("aria-hidden", "true");
  const titleText = document.createElement("span");
  titleText.textContent = notification.title;
  title.append(icon, titleText);

  const body = document.createElement("div");
  body.className = "token-detail";
  body.textContent = notification.body;
  info.append(title, body);
  item.append(info);

  if (!notification.read_at) {
    const button = document.createElement("button");
    button.className = "appointment-action";
    button.type = "button";
    button.textContent = "Mark read";
    button.addEventListener("click", () => markNotificationRead(notification.id));
    item.append(button);
  }
  return item;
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
    .select("id, name, city, timezone")
    .eq("active", true)
    .order("name");
  if (error) throw error;

  patientHospital.replaceChildren();
  addOption(patientHospital, "", "Choose a hospital");
  const hospitalList = byId("patientHospitalList");
  hospitalList.replaceChildren();
  hospitalTimezones.clear();
  for (const hospital of hospitals) {
    hospitalTimezones.set(hospital.id, hospital.timezone || "Asia/Kathmandu");
    addOption(patientHospital, hospital.id, hospital.city ? `${hospital.name} · ${hospital.city}` : hospital.name);
    addPatientHospital(hospital);
  }
  if (hospitals.length) {
    patientHospital.value = hospitals[0].id;
    currentHospitalTimezone = hospitalTimezones.get(patientHospital.value);
    updateAppointmentDateBounds();
    await loadDepartments(patientHospital.value, patientDepartment);
    await refreshAvailableSlots();
  } else {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "No participating hospitals are configured yet. Please check back later.";
    hospitalList.append(empty);
    patientDepartment.replaceChildren();
    addOption(patientDepartment, "", "No services available");
    patientDepartment.disabled = true;
  }
}

function updateAppointmentDateBounds() {
  const today = dateKeyInTimezone(new Date(), currentHospitalTimezone);
  appointmentDate.min = today;
  appointmentDate.max = shiftDateKey(today, 60);
  if (!appointmentDate.value || appointmentDate.value < appointmentDate.min || appointmentDate.value > appointmentDate.max) {
    appointmentDate.value = today;
  }
  byId("appointmentTimezone").textContent = `(${currentHospitalTimezone})`;
}

async function refreshAvailableSlots() {
  appointmentTime.replaceChildren();
  addOption(appointmentTime, "", "Choose an available time");
  appointmentTime.disabled = true;
  if (!patientDepartment.value || !appointmentDate.value) return;

  const { data, error } = await supabaseClient.rpc("available_appointment_slots", {
    p_department_id: patientDepartment.value,
    p_appointment_date: appointmentDate.value
  });
  if (error) throw error;

  let availableCount = 0;
  for (const slot of data) {
    const option = document.createElement("option");
    option.value = slot.slot_time;
    option.textContent = `${formatAppointmentDate(appointmentDate.value, slot.slot_time).split(" · ")[1]}${slot.available ? "" : " · Booked"}`;
    option.disabled = !slot.available;
    appointmentTime.append(option);
    if (slot.available) availableCount += 1;
  }

  if (availableCount === 0) {
    appointmentTime.replaceChildren();
    addOption(appointmentTime, "", "No appointment times available");
    return;
  }
  appointmentTime.disabled = false;
}

async function loadStaffServices() {
  const { data: memberships, error } = await supabaseClient
    .from("hospital_members")
    .select("hospital_id, member_role, hospitals(id, name, timezone)")
    .eq("user_id", currentUser.id)
    .in("member_role", ["staff", "admin"]);
  if (error) throw error;

  const hospitalMap = new Map();
  staffServiceTimezones.clear();
  for (const membership of memberships) {
    const hospital = membership.hospitals;
    if (hospital) hospitalMap.set(hospital.id, {
      name: hospital.name,
      timezone: hospital.timezone || "Asia/Kathmandu"
    });
  }

  staffService.replaceChildren();
  const services = [];
  for (const [hospitalId, hospital] of hospitalMap) {
    const { data: departments, error: departmentError } = await supabaseClient
      .from("departments")
      .select("id, name")
      .eq("hospital_id", hospitalId)
      .eq("active", true)
      .order("name");
    if (departmentError) throw departmentError;
    for (const department of departments) {
      services.push({ id: department.id, label: `${hospital.name} · ${department.name}`, timezone: hospital.timezone });
      staffServiceTimezones.set(department.id, hospital.timezone);
    }
  }

  addOption(staffService, "", services.length ? "Choose a service" : "No assigned hospital services");
  for (const service of services) addOption(staffService, service.id, service.label);
  staffService.disabled = services.length === 0;
  if (services.length) {
    staffService.value = services[0].id;
    await refreshStaffQueue();
    await refreshStaffAppointments();
  } else {
    byId("staffQueue").innerHTML = "";
    addEmptyState(byId("staffQueue"), "Your account has no assigned hospital services. Ask an administrator to provision your staff access.");
    byId("staffAppointments").replaceChildren();
    addEmptyState(byId("staffAppointments"), "Upcoming appointments appear after an administrator assigns your hospital services.");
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

  const activeTokens = data.filter((token) => ["waiting", "called"].includes(token.status));
  updatePatientSummary(
    "activeTokenCount",
    "activeTokenLabel",
    activeTokens.length,
    activeTokens.length === 1 ? "Active queue token" : "Active queue tokens"
  );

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

async function refreshPatientAppointments() {
  const [appointmentsResult, scheduledCountResult] = await Promise.all([
    supabaseClient
    .from("appointments")
    .select("id, patient_name, appointment_date, appointment_time, status, departments(name, hospitals(name, timezone))")
    .eq("patient_id", currentUser.id)
    .order("appointment_date", { ascending: false })
    .order("appointment_time", { ascending: false })
    .limit(20),
    supabaseClient
      .from("appointments")
      .select("id", { count: "exact", head: true })
      .eq("patient_id", currentUser.id)
      .eq("status", "scheduled")
  ]);
  if (appointmentsResult.error) throw appointmentsResult.error;
  if (scheduledCountResult.error) throw scheduledCountResult.error;

  const { data } = appointmentsResult;
  const scheduledCount = scheduledCountResult.count || 0;
  updatePatientSummary(
    "appointmentCount",
    "appointmentCountLabel",
    scheduledCount,
    scheduledCount === 1 ? "Scheduled visit" : "Scheduled visits"
  );

  const list = byId("patientAppointments");
  list.replaceChildren();
  if (!data.length) {
    addEmptyState(list, "No appointments yet. Select a hospital service and choose an available time.");
    return;
  }
  data.sort((a, b) => {
    if (a.status === "scheduled" && b.status !== "scheduled") return -1;
    if (b.status === "scheduled" && a.status !== "scheduled") return 1;
    const dateOrder = a.appointment_date.localeCompare(b.appointment_date);
    return dateOrder || a.appointment_time.localeCompare(b.appointment_time);
  });
  for (const appointment of data) list.append(appointmentMarkup(appointment));
}

async function refreshStaffAppointments() {
  const departmentId = staffService.value;
  const list = byId("staffAppointments");
  list.replaceChildren();
  if (!departmentId) return;

  const timeZone = staffServiceTimezones.get(departmentId) || "Asia/Kathmandu";
  const today = dateKeyInTimezone(new Date(), timeZone);
  const { data, error } = await supabaseClient
    .from("appointments")
    .select("id, patient_name, appointment_date, appointment_time, status, departments(name, hospitals(name, timezone))")
    .eq("department_id", departmentId)
    .eq("status", "scheduled")
    .gte("appointment_date", today)
    .order("appointment_date")
    .order("appointment_time")
    .limit(50);
  if (error) throw error;

  if (!data.length) {
    addEmptyState(list, "There are no upcoming appointments for this service.");
    return;
  }
  for (const appointment of data) list.append(appointmentMarkup(appointment, true));
}

async function refreshNotifications() {
  const { error: reminderError } = await supabaseClient.rpc("create_due_appointment_reminders");
  if (reminderError) throw reminderError;

  const { data, error } = await supabaseClient
    .from("notifications")
    .select("id, type, title, body, read_at, created_at")
    .eq("user_id", currentUser.id)
    .order("created_at", { ascending: false })
    .limit(15);
  if (error) throw error;

  const list = byId("patientNotifications");
  list.replaceChildren();
  const unreadCount = data.filter((notification) => !notification.read_at).length;
  updatePatientSummary(
    "unreadNotificationCount",
    "unreadNotificationLabel",
    unreadCount,
    unreadCount === 1 ? "Recent unread update" : "Recent unread updates"
  );
  const badge = byId("notificationCount");
  badge.textContent = String(unreadCount);
  badge.hidden = unreadCount === 0;
  if (!data.length) {
    addEmptyState(list, "You are all caught up. Queue updates and appointment reminders will appear here.");
    return;
  }
  for (const notification of data) list.append(notificationMarkup(notification));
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

async function markNotificationRead(notificationId) {
  try {
    const { error } = await supabaseClient.rpc("mark_notification_read", {
      p_notification_id: notificationId
    });
    if (error) throw error;
    await refreshNotifications();
  } catch (error) {
    showError(error);
  }
}

async function cancelAppointment(appointmentId) {
  const message = byId("appointmentMessage");
  setMessage(message, "");
  try {
    const { error } = await supabaseClient.rpc("cancel_appointment", {
      p_appointment_id: appointmentId
    });
    if (error) throw error;
    setMessage(message, "Your appointment has been cancelled.", "success");
    await Promise.all([refreshPatientAppointments(), refreshNotifications(), refreshAvailableSlots()]);
  } catch (error) {
    showError(error, message);
  }
}

async function updateAppointmentStatus(appointmentId, status) {
  const message = byId("staffMessage");
  setMessage(message, "");
  try {
    const { error } = await supabaseClient.rpc("update_appointment_status", {
      p_appointment_id: appointmentId,
      p_status: status
    });
    if (error) throw error;
    setMessage(message, `Appointment marked ${status.replaceAll("_", " ")}.`, "success");
    await refreshStaffAppointments();
  } catch (error) {
    showError(error, message);
  }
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
    .select("display_name, account_role, gender")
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
    document.body.classList.add("patient-dashboard");
    const gender = (profile.gender || currentUser.user_metadata?.gender || "").toLowerCase();
    document.body.classList.toggle("patient-male-dashboard", gender === "male");
    document.body.classList.toggle("patient-female-dashboard", gender === "female");
    const firstName = displayName.trim().split(/\s+/)[0] || "Patient";
    byId("patientDisplayName").textContent = displayName;
    byId("patientGreetingName").textContent = firstName;
    byId("patientAvatar").textContent = displayName.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
    byId("welcomeCopy").textContent = "Request a token before your visit and keep track of your place in the queue.";
    showPatientView();
    await loadPatientHospitals();
    await Promise.all([
      refreshPatientTokens(),
      refreshPatientAppointments(),
      refreshNotifications()
    ]);
  } else {
    document.body.classList.add("staff-dashboard");
    byId("welcomeCopy").textContent = currentRole === "admin"
      ? "Oversee your hospital queue and support the care team."
      : "Manage today's queue and register patients who arrive in person.";
    showStaffView();
    await loadStaffServices();
  }

  refreshTimer = window.setInterval(async () => {
    try {
      if (currentRole === "patient") {
        await Promise.all([
          refreshPatientTokens(),
          refreshPatientAppointments(),
          refreshNotifications()
        ]);
      } else {
        await Promise.all([refreshStaffQueue(), refreshStaffAppointments()]);
      }
    } catch (error) {
      showError(error, currentRole === "patient" ? byId("patientMessage") : byId("staffMessage"));
    }
  }, 20000);
}

patientHospital.addEventListener("change", async () => {
  try {
    currentHospitalTimezone = hospitalTimezones.get(patientHospital.value) || "Asia/Kathmandu";
    updateAppointmentDateBounds();
    await loadDepartments(patientHospital.value, patientDepartment);
    await refreshAvailableSlots();
  } catch (error) {
    showError(error, byId("patientMessage"));
  }
});

patientDepartment.addEventListener("change", async () => {
  try {
    await refreshAvailableSlots();
  } catch (error) {
    showError(error, byId("appointmentMessage"));
  }
});

appointmentDate.addEventListener("change", async () => {
  try {
    await refreshAvailableSlots();
  } catch (error) {
    showError(error, byId("appointmentMessage"));
  }
});

staffService.addEventListener("change", async () => {
  try {
    await Promise.all([refreshStaffQueue(), refreshStaffAppointments()]);
  } catch (error) {
    showError(error, byId("staffMessage"));
  }
});

byId("appointmentForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = byId("bookAppointmentButton");
  const message = byId("appointmentMessage");
  setMessage(message, "");
  if (!patientDepartment.value) {
    setMessage(message, "Choose an available hospital service first.", "error");
    return;
  }
  if (!appointmentDate.value || !appointmentTime.value) {
    setMessage(message, "Choose an available date and appointment time.", "error");
    return;
  }

  button.disabled = true;
  setMessage(message, "Booking your appointment…");
  try {
    const { error } = await supabaseClient.rpc("book_appointment", {
      p_department_id: patientDepartment.value,
      p_appointment_date: appointmentDate.value,
      p_appointment_time: appointmentTime.value
    });
    if (error) throw error;
    setMessage(message, "Appointment booked. You will see reminders and updates in Notifications.", "success");
    await Promise.all([
      refreshAvailableSlots(),
      refreshPatientAppointments(),
      refreshNotifications()
    ]);
  } catch (error) {
    showError(error, message);
  } finally {
    button.disabled = false;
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
    await Promise.all([refreshPatientTokens(), refreshNotifications()]);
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

async function signOut() {
  try {
    const { error } = await supabaseClient.auth.signOut();
    if (error) throw error;
    if (refreshTimer) window.clearInterval(refreshTimer);
    window.location.href = "login.html";
  } catch (error) {
    showError(error);
  }
}

byId("logout").addEventListener("click", signOut);
byId("patientLogout").addEventListener("click", signOut);

document.querySelectorAll("[data-patient-view-link]").forEach((link) => {
  link.addEventListener("click", () => showPatientView(link.dataset.patientViewLink));
});

document.querySelectorAll("[data-staff-view-link]").forEach((link) => {
  link.addEventListener("click", () => showStaffView(link.dataset.staffViewLink));
});

window.addEventListener("hashchange", () => {
  if (currentRole === "patient") showPatientView();
  else if (currentRole === "staff" || currentRole === "admin") showStaffView();
});

initializeDashboard().catch((error) => showError(error));
