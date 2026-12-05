const SUPABASE_URL = "https://mckdrmiixvuhplcoewqb.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_QM8HB14Ze8CXzwRHK0CpWg_ogEL3AFk";
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

const form = document.querySelector("#newPasswordForm");
const password = document.querySelector("#password");
const confirmPassword = document.querySelector("#confirmPassword");
const passwordError = document.querySelector("#passwordError");
const confirmError = document.querySelector("#confirmError");
const submitButton = document.querySelector("#submitButton");
const submitText = document.querySelector("#submitText");
const message = document.querySelector("#formMessage");
const passwordRules = {
  length: (value) => value.length >= 12,
  upper: (value) => /[A-Z]/.test(value),
  lower: (value) => /[a-z]/.test(value),
  number: (value) => /\d/.test(value),
  symbol: (value) => /[^A-Za-z0-9]/.test(value)
};

function setMessage(text, type = "") {
  message.textContent = text;
  message.className = `form-message ${type}`.trim();
}

function updatePasswordRequirements() {
  const value = password.value;
  const metRules = Object.values(passwordRules).filter((passes) => passes(value)).length;
  const score = value.length === 0
    ? 0
    : Math.min(4, Math.max(1,
      (value.length >= 8 ? 1 : 0) +
      (value.length >= 12 ? 1 : 0) +
      (metRules >= 3 ? 1 : 0) +
      (metRules === 5 ? 1 : 0)
    ));
  const isAcceptable = score >= 2;
  const strengthMeter = document.querySelector(".password-strength");
  strengthMeter.dataset.strength = String(score);
  strengthMeter.setAttribute("aria-valuenow", String(score));
  if (isAcceptable) {
    password.classList.remove("invalid");
    passwordError.textContent = "";
  }
}

password.addEventListener("input", updatePasswordRequirements);

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  setMessage("");

  passwordError.textContent = "";
  confirmError.textContent = "";
  password.classList.remove("invalid");
  confirmPassword.classList.remove("invalid");

  updatePasswordRequirements();
  const passwordScore = Number(document.querySelector(".password-strength").dataset.strength);
  if (passwordScore < 2) {
    passwordError.textContent = "Choose a stronger password.";
    password.classList.add("invalid");
    return;
  }
  if (password.value !== confirmPassword.value) {
    confirmError.textContent = "Passwords do not match.";
    confirmPassword.classList.add("invalid");
    return;
  }

  submitButton.disabled = true;
  submitText.textContent = "Updating...";
  try {
    const { error } = await supabaseClient.auth.updateUser({ password: password.value });
    if (error) throw error;
    setMessage("Password updated successfully. Redirecting to sign in...", "success");
    await supabaseClient.auth.signOut();
    setTimeout(() => { window.location.href = "login.html"; }, 1200);
  } catch (error) {
    setMessage(error.message || "Could not update your password.", "error");
  } finally {
    submitButton.disabled = false;
    submitText.textContent = "Update password";
  }
});
