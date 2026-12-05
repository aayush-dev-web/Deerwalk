const SUPABASE_URL = "https://mckdrmiixvuhplcoewqb.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_QM8HB14Ze8CXzwRHK0CpWg_ogEL3AFk";
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

const form = document.querySelector("#authForm");
const submitText = document.querySelector("#submitText");
const submitButton = document.querySelector("#submitButton");
const switchModeButton = document.querySelector("#switchMode");
const passwordInput = document.querySelector("#password");
const identifierInput = document.querySelector("#email");
const emailError = document.querySelector("#emailError");
const passwordError = document.querySelector("#passwordError");
const formMessage = document.querySelector("#formMessage");
const togglePassword = document.querySelector("#togglePassword");
const forgotPasswordButton = document.querySelector("#forgotPassword");
const selectedRole = () => document.querySelector('input[name="loginAccountType"]:checked').value;

let isLoading = false;

function setMessage(message, type = "") {
  formMessage.textContent = message;
  formMessage.className = `form-message ${type}`.trim();
}

function setLoading(loading, label) {
  isLoading = loading;
  submitButton.disabled = loading;
  submitText.textContent = loading ? label : "Log in";
}

function setFieldError(input, errorElement, message) {
  errorElement.textContent = message;
  input.classList.toggle("invalid", Boolean(message));
  return !message;
}

function getIdentifier() {
  return identifierInput.value.trim();
}

function validateIdentifier() {
  const identifier = getIdentifier();
  if (!identifier) {
    setFieldError(identifierInput, emailError, "Enter your phone number or email.");
    return null;
  }

  if (identifier.includes("@")) {
    if (!/^\S+@\S+\.\S+$/.test(identifier)) {
      setFieldError(identifierInput, emailError, "Enter a valid email address.");
      return null;
    }
    setFieldError(identifierInput, emailError, "");
    return { type: "email", value: identifier.toLowerCase() };
  }

  if (!/^\+[1-9]\d{7,14}$/.test(identifier)) {
    setFieldError(identifierInput, emailError, "Use an international phone number, including country code (for example, +977…).");
    return null;
  }
  setFieldError(identifierInput, emailError, "");
  return { type: "phone", value: identifier };
}

function validatePassword() {
  const value = passwordInput.value;
  if (!value) {
    setFieldError(passwordInput, passwordError, "Password is required.");
    return false;
  }
  if (value.length < 6) {
    setFieldError(passwordInput, passwordError, "Password must contain at least 6 characters.");
    return false;
  }
  setFieldError(passwordInput, passwordError, "");
  return true;
}

async function validateAccountRole(userId) {
  const { data: profile, error } = await supabaseClient
    .from("profiles")
    .select("account_role")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;
  if (!profile) throw new Error("Your Sajilo Care profile is not configured. Please contact the site administrator.");

  const role = selectedRole();
  const hasStaffAccess = profile.account_role === "staff" || profile.account_role === "admin";
  if (role === "staff" && !hasStaffAccess) {
    const { error: signOutError } = await supabaseClient.auth.signOut();
    if (signOutError) throw signOutError;
    throw new Error("Your staff account is waiting for hospital administrator approval. You can sign in as Patient / User while the request is pending.");
  }
  if (role === "patient" && profile.account_role !== "patient") {
    const { error: signOutError } = await supabaseClient.auth.signOut();
    if (signOutError) throw signOutError;
    throw new Error("This is a hospital staff account. Select Hospital Staff to continue.");
  }
}

async function completeLogin(userId) {
  await validateAccountRole(userId);
  setMessage("Login successful. Opening your dashboard…", "success");
  window.location.href = "dashboard.html";
}

function updateForgotPasswordVisibility() {
  forgotPasswordButton.hidden = !getIdentifier().includes("@");
}

function getOAuthErrorFromUrl() {
  const callbackUrl = new URL(window.location.href);
  const callbackParams = new URLSearchParams(callbackUrl.hash.slice(1));
  const errorDescription = callbackUrl.searchParams.get("error_description")
    || callbackParams.get("error_description");
  const errorCode = callbackUrl.searchParams.get("error")
    || callbackParams.get("error");
  if (!errorDescription && !errorCode) return null;

  sessionStorage.removeItem("sajilocareOAuthRole");
  callbackUrl.search = "";
  callbackUrl.hash = "";
  window.history.replaceState({}, document.title, callbackUrl.pathname);
  return errorDescription || errorCode;
}

identifierInput.addEventListener("input", () => {
  updateForgotPasswordVisibility();
  if (identifierInput.classList.contains("invalid")) validateIdentifier();
});

passwordInput.addEventListener("input", () => {
  if (passwordInput.classList.contains("invalid")) validatePassword();
});

togglePassword.addEventListener("click", () => {
  const showing = passwordInput.type === "text";
  passwordInput.type = showing ? "password" : "text";
  togglePassword.setAttribute("aria-label", showing ? "Show password" : "Hide password");
  togglePassword.innerHTML = `<i class="fa-solid ${showing ? "fa-eye-slash" : "fa-eye"}" aria-hidden="true"></i>`;
});

switchModeButton.addEventListener("click", (event) => {
  event.preventDefault();
  window.location.href = selectedRole() === "staff"
    ? "signup.html?accountType=staff"
    : "signup.html?accountType=patient";
});

document.querySelectorAll('input[name="loginAccountType"]').forEach((input) => {
  input.addEventListener("change", () => {
    const roleSwitch = document.querySelector("#loginRoleSwitch");
    roleSwitch.classList.toggle("role-staff", input.value === "staff" && input.checked);
    roleSwitch.classList.toggle("role-patient", input.value === "patient" && input.checked);
    if (formMessage.textContent) setMessage("");
  });
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (isLoading) return;
  setMessage("");

  const identifier = validateIdentifier();
  const passwordValid = validatePassword();
  if (!identifier || !passwordValid) return;

  setLoading(true, "Logging in…");
  try {
    const credentials = identifier.type === "email"
      ? { email: identifier.value, password: passwordInput.value }
      : { phone: identifier.value, password: passwordInput.value };
    const { data, error } = await supabaseClient.auth.signInWithPassword(credentials);
    if (error) throw error;
    if (!data.user) throw new Error("Sign-in did not return an authenticated user. Try again.");
    await completeLogin(data.user.id);
  } catch (error) {
    setMessage(error.message || "Something went wrong. Please try again.", "error");
  } finally {
    setLoading(false);
  }
});

document.querySelectorAll("[data-provider]").forEach((button) => {
  button.addEventListener("click", async () => {
    if (isLoading) return;
    setMessage("");
    const role = selectedRole();
    const redirectTo = new URL("login.html", window.location.href).toString();
    isLoading = true;
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    sessionStorage.setItem("sajilocareOAuthRole", role);
    try {
      const { error } = await supabaseClient.auth.signInWithOAuth({
        provider: button.dataset.provider,
        options: { redirectTo }
      });
      if (error) throw error;
    } catch (error) {
      sessionStorage.removeItem("sajilocareOAuthRole");
      const errorText = error.message || "";
      const providerDisabled = button.dataset.provider === "google"
        && /provider.*(not enabled|disabled)|unsupported provider/i.test(errorText);
      setMessage(
        providerDisabled
          ? "Google sign-in is not enabled in Supabase yet. Enable Google under Authentication → Sign In / Providers, then try again."
          : errorText || "Google sign-in could not be started.",
        "error"
      );
      button.disabled = false;
      button.removeAttribute("aria-busy");
      isLoading = false;
    }
  });
});

const oauthCallbackError = getOAuthErrorFromUrl();
if (oauthCallbackError) setMessage(`Google sign-in failed: ${oauthCallbackError}`, "error");

supabaseClient.auth.getSession().then(async ({ data, error }) => {
  if (error) throw error;
  if (oauthCallbackError) return;
  if (!data.session) {
    sessionStorage.removeItem("sajilocareOAuthRole");
    return;
  }

  const requestedRole = sessionStorage.getItem("sajilocareOAuthRole");
  if (!requestedRole) {
    window.location.href = "dashboard.html";
    return;
  }

  sessionStorage.removeItem("sajilocareOAuthRole");
  const roleOption = document.querySelector(`input[name="loginAccountType"][value="${requestedRole}"]`);
  if (!roleOption) throw new Error("The selected account type is not available.");
  roleOption.checked = true;
  roleOption.dispatchEvent(new Event("change"));
  await completeLogin(data.session.user.id);
}).catch((error) => {
  setMessage(error.message || "Could not check your login session.", "error");
});
