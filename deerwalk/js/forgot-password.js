const SUPABASE_URL = "https://mckdrmiixvuhplcoewqb.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_QM8HB14Ze8CXzwRHK0CpWg_ogEL3AFk";
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

const form = document.querySelector("#resetForm");
const identifierInput = document.querySelector("#email");
const identifierError = document.querySelector("#emailError");
const codeGroup = document.querySelector("#codeGroup");
const codeInput = document.querySelector("#code");
const codeError = document.querySelector("#codeError");
const newPasswordGroup = document.querySelector("#newPasswordGroup");
const newPasswordInput = document.querySelector("#newPassword");
const newPasswordError = document.querySelector("#newPasswordError");
const confirmPasswordGroup = document.querySelector("#confirmPasswordGroup");
const confirmPasswordInput = document.querySelector("#confirmPassword");
const confirmPasswordError = document.querySelector("#confirmPasswordError");
const submitButton = document.querySelector("#submitButton");
const submitText = document.querySelector("#submitText");
const resendButton = document.querySelector("#resendCode");
const message = document.querySelector("#formMessage");
const recoveryTitle = document.querySelector("#recoveryTitle");
const recoverySubtitle = document.querySelector("#recoverySubtitle");
const passwordRules = [
  (value) => value.length >= 12,
  (value) => /[A-Z]/.test(value),
  (value) => /[a-z]/.test(value),
  (value) => /\d/.test(value),
  (value) => /[^A-Za-z0-9]/.test(value)
];

let recoveryStep = "request";
let recoveryIdentifier = "";
let isLoading = false;

function setMessage(text, type = "") {
  message.textContent = text;
  message.className = `form-message ${type}`.trim();
}

function setFieldError(input, errorElement, text) {
  errorElement.textContent = text;
  input.classList.toggle("invalid", Boolean(text));
  return !text;
}

function validateIdentifier() {
  const value = identifierInput.value.trim();
  if (!value) {
    setFieldError(identifierInput, identifierError, "Enter your email address.");
    return null;
  }
  if (!/^\S+@\S+\.\S+$/.test(value)) {
    setFieldError(identifierInput, identifierError, "Enter a valid email address.");
    return null;
  }
  setFieldError(identifierInput, identifierError, "");
  return { type: "email", value: value.toLowerCase() };
}

function updatePasswordMeter() {
  const passed = passwordRules.filter((rule) => rule(newPasswordInput.value)).length;
  const score = newPasswordInput.value.length ? Math.max(1, Math.min(4, Math.floor(passed * 4 / passwordRules.length))) : 0;
  const meter = newPasswordGroup.querySelector(".password-strength");
  meter.dataset.strength = String(score);
  meter.setAttribute("aria-valuenow", String(score));
  if (score >= 2) {
    newPasswordInput.classList.remove("invalid");
    newPasswordError.textContent = "";
  }
}

function setLoading(loading, label) {
  isLoading = loading;
  submitButton.disabled = loading;
  resendButton.disabled = loading;
  if (loading) submitText.textContent = label;
}

async function sendRecoveryCode() {
  const identifier = validateIdentifier();
  if (!identifier) return;
  recoveryIdentifier = identifier.value;

  setLoading(true, "Sending code…");
  setMessage("");
  try {
    const result = await supabaseClient.auth.resetPasswordForEmail(recoveryIdentifier);
    if (result.error) throw result.error;

    recoveryStep = "verify";
    identifierInput.readOnly = true;
    codeGroup.hidden = false;
    codeInput.required = true;
    resendButton.hidden = false;
    recoverySubtitle.textContent = `Enter the six-digit code sent to ${recoveryIdentifier}.`;
    submitText.textContent = "Verify code";
    setMessage(`A verification code was sent to ${recoveryIdentifier}.`, "success");
    codeInput.focus();
  } catch (error) {
    setMessage(error.message || "Could not send a password reset code.", "error");
  } finally {
    setLoading(false);
    if (recoveryStep === "request") submitText.textContent = "Continue";
  }
}

async function verifyRecoveryCode() {
  const token = codeInput.value.trim();
  if (!/^\d{6}$/.test(token)) {
    setFieldError(codeInput, codeError, "Enter the six-digit code we sent you.");
    return;
  }
  setLoading(true, "Verifying code…");
  setMessage("");
  try {
    const { error } = await supabaseClient.auth.verifyOtp({
      email: recoveryIdentifier,
      token,
      type: "recovery"
    });
    if (error) throw error;

    recoveryStep = "password";
    codeGroup.hidden = true;
    codeInput.required = false;
    resendButton.hidden = true;
    newPasswordGroup.hidden = false;
    confirmPasswordGroup.hidden = false;
    newPasswordInput.required = true;
    confirmPasswordInput.required = true;
    recoveryTitle.textContent = "Create new password";
    recoverySubtitle.textContent = "Choose a strong password for your Sajilo Care account.";
    submitText.textContent = "Update password";
    newPasswordInput.focus();
  } catch (error) {
    setMessage(error.message || "Could not verify this code.", "error");
  } finally {
    setLoading(false);
    if (recoveryStep === "verify") submitText.textContent = "Verify code";
  }
}

async function updatePassword() {
  const password = newPasswordInput.value;
  updatePasswordMeter();
  const passwordScore = Number(newPasswordGroup.querySelector(".password-strength").dataset.strength);
  const passwordValid = setFieldError(
    newPasswordInput,
    newPasswordError,
    passwordScore >= 2 ? "" : "Choose a stronger password."
  );
  const confirmationValid = setFieldError(
    confirmPasswordInput,
    confirmPasswordError,
    confirmPasswordInput.value === password && confirmPasswordInput.value
      ? ""
      : "Passwords do not match."
  );
  if (!passwordValid || !confirmationValid) return;

  setLoading(true, "Updating password…");
  setMessage("");
  try {
    const { error } = await supabaseClient.auth.updateUser({ password });
    if (error) throw error;
    setMessage("Password updated. Returning you to login…", "success");
    await supabaseClient.auth.signOut();
    window.setTimeout(() => { window.location.href = "login.html"; }, 1200);
  } catch (error) {
    setMessage(error.message || "Could not update your password.", "error");
  } finally {
    setLoading(false);
    if (recoveryStep === "password") submitText.textContent = "Update password";
  }
}

identifierInput.addEventListener("input", () => {
  if (!identifierInput.readOnly) setFieldError(identifierInput, identifierError, "");
});

codeInput.addEventListener("input", () => {
  codeInput.value = codeInput.value.replace(/\D/g, "").slice(0, 6);
  setFieldError(codeInput, codeError, "");
});

newPasswordInput.addEventListener("input", updatePasswordMeter);

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (isLoading) return;
  if (recoveryStep === "request") await sendRecoveryCode();
  else if (recoveryStep === "verify") await verifyRecoveryCode();
  else await updatePassword();
});

resendButton.addEventListener("click", sendRecoveryCode);

document.querySelector("#contactSupport").addEventListener("click", () => {
  document.querySelector("#supportMessage").hidden = false;
});
