const SUPABASE_URL = "https://mckdrmiixvuhplcoewqb.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_QM8HB14Ze8CXzwRHK0CpWg_ogEL3AFk";
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

const email = sessionStorage.getItem("signupEmail");
const form = document.querySelector("#verifyForm");
const code = document.querySelector("#code");
const codeError = document.querySelector("#codeError");
const submitButton = document.querySelector("#submitButton");
const submitText = document.querySelector("#submitText");
const resendButton = document.querySelector("#resendCode");
const message = document.querySelector("#formMessage");

document.querySelector("#emailAddress").textContent = email || "your email";

function setMessage(text, type = "") {
  message.textContent = text;
  message.className = `form-message ${type}`.trim();
}

code.addEventListener("input", () => {
  code.value = code.value.replace(/\D/g, "").slice(0, 6);
  code.classList.remove("invalid");
  codeError.textContent = "";
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  setMessage("");
  const token = code.value.trim();
  if (!email) {
    setMessage("Sign up again to request a verification code.", "error");
    return;
  }
  if (!/^\d{6}$/.test(token)) {
    code.classList.add("invalid");
    codeError.textContent = "Enter the six-digit code from your email.";
    return;
  }

  submitButton.disabled = true;
  submitText.textContent = "Verifying...";
  try {
    const { error } = await supabaseClient.auth.verifyOtp({ email, token, type: "signup" });
    if (error) throw error;
    sessionStorage.removeItem("signupEmail");
    setMessage("Email verified. Opening your workspace...", "success");
    window.location.href = "dashboard.html";
  } catch (error) {
    setMessage(error.message || "Could not verify this code.", "error");
  } finally {
    submitButton.disabled = false;
    submitText.textContent = "Verify and create account";
  }
});

resendButton.addEventListener("click", async () => {
  setMessage("");
  if (!email) {
    setMessage("Sign up again to request a verification code.", "error");
    return;
  }

  resendButton.disabled = true;
  try {
    const { error } = await supabaseClient.auth.resend({ type: "signup", email });
    if (error) throw error;
    setMessage("A new verification code has been sent.", "success");
  } catch (error) {
    setMessage(error.message || "Could not resend the verification code.", "error");
  } finally {
    resendButton.disabled = false;
  }
});
