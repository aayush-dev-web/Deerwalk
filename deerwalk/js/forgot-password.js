const SUPABASE_URL = "https://mckdrmiixvuhplcoewqb.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_QM8HB14Ze8CXzwRHK0CpWg_ogEL3AFk";
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

const form = document.querySelector("#resetForm");
const email = document.querySelector("#email");
const emailError = document.querySelector("#emailError");
const submitButton = document.querySelector("#submitButton");
const submitText = document.querySelector("#submitText");
const message = document.querySelector("#formMessage");
const codeGroup = document.querySelector("#codeGroup");
const code = document.querySelector("#code");
const codeError = document.querySelector("#codeError");
const resendButton = document.querySelector("#resendCode");
let codeSent = false;

function setMessage(text, type = "") {
  message.textContent = text;
  message.className = `form-message ${type}`.trim();
}

email.addEventListener("input", () => {
  email.classList.remove("invalid");
  emailError.textContent = "";
});

code.addEventListener("input", () => {
  code.value = code.value.replace(/\D/g, "").slice(0, 6);
  codeError.textContent = "";
  code.classList.remove("invalid");
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  setMessage("");

  const value = email.value.trim();
  if (!codeSent && !/^\S+@\S+\.\S+$/.test(value)) {
    email.classList.add("invalid");
    emailError.textContent = "Enter a valid email address.";
    return;
  }

  submitButton.disabled = true;

  try {
    if (!codeSent) {
      email.classList.remove("invalid");
      emailError.textContent = "";
      submitText.textContent = "Sending code...";
      const { error } = await supabaseClient.auth.resetPasswordForEmail(value);
      if (error) throw error;
      codeSent = true;
      sessionStorage.setItem("recoveryEmail", value);
      email.readOnly = true;
      codeGroup.hidden = false;
      code.required = true;
      resendButton.hidden = false;
      submitText.textContent = "Verify code";
      setMessage("A six-digit code has been sent to your email.", "success");
    } else {
      const token = code.value.trim();
      if (!/^\d{6}$/.test(token)) {
        code.classList.add("invalid");
        codeError.textContent = "Enter the six-digit code from your email.";
        return;
      }
      submitText.textContent = "Verifying...";
      const { error } = await supabaseClient.auth.verifyOtp({
        email: sessionStorage.getItem("recoveryEmail"),
        token,
        type: "recovery"
      });
      if (error) throw error;
      window.location.href = "reset-password.html";
    }
  } catch (error) {
    setMessage(error.message || "Could not complete password recovery.", "error");
  } finally {
    submitButton.disabled = false;
    if (!codeSent) submitText.textContent = "Send reset code";
    else if (submitText.textContent === "Verifying...") submitText.textContent = "Verify code";
  }
});

resendButton.addEventListener("click", async () => {
  const value = sessionStorage.getItem("recoveryEmail");
  if (!value) {
    setMessage("Enter your email address to request a reset code.", "error");
    codeSent = false;
    email.readOnly = false;
    codeGroup.hidden = true;
    resendButton.hidden = true;
    submitText.textContent = "Send reset code";
    return;
  }

  resendButton.disabled = true;
  setMessage("");
  try {
    const { error } = await supabaseClient.auth.resetPasswordForEmail(value);
    if (error) throw error;
    setMessage("A new six-digit code has been sent.", "success");
  } catch (error) {
    setMessage(error.message || "Could not resend the reset code.", "error");
  } finally {
    resendButton.disabled = false;
  }
});
