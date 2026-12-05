const SUPABASE_URL = "https://mckdrmiixvuhplcoewqb.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_QM8HB14Ze8CXzwRHK0CpWg_ogEL3AFk";

const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

const form = document.querySelector("#authForm");
const formTitle = document.querySelector("#formTitle");
const formSubtitle = document.querySelector("#formSubtitle");
const submitText = document.querySelector("#submitText");
const submitButton = document.querySelector("#submitButton");
const switchModeButton = document.querySelector("#switchMode");
const switchPrompt = document.querySelector("#switchPrompt");
const forgotPasswordButton = document.querySelector("#forgotPassword");
const passwordInput = document.querySelector("#password");
const emailInput = document.querySelector("#email");
const emailError = document.querySelector("#emailError");
const passwordError = document.querySelector("#passwordError");
const formMessage = document.querySelector("#formMessage");
const togglePassword = document.querySelector("#togglePassword");

let isSignUp = false;

function setMessage(message, type = "") {
  formMessage.textContent = message;
  formMessage.className = `form-message ${type}`.trim();
}

function setLoading(isLoading) {
  submitButton.disabled = isLoading;
  submitButton.querySelector("#submitText").textContent = isLoading
    ? (isSignUp ? "Creating account..." : "Signing in...")
    : (isSignUp ? "Create account" : "Sign in");
}

function validateEmail() {
  const value = emailInput.value.trim();
  if (!value) {
    emailError.textContent = "Email address is required.";
    emailInput.classList.add("invalid");
    return false;
  }
  if (!/^\S+@\S+\.\S+$/.test(value)) {
    emailError.textContent = "Enter a valid email address.";
    emailInput.classList.add("invalid");
    return false;
  }
  emailError.textContent = "";
  emailInput.classList.remove("invalid");
  return true;
}

function validatePassword() {
  const value = passwordInput.value;
  if (!value) {
    passwordError.textContent = "Password is required.";
    passwordInput.classList.add("invalid");
    return false;
  }
  if (value.length < 6) {
    passwordError.textContent = "Password must contain at least 6 characters.";
    passwordInput.classList.add("invalid");
    return false;
  }
  passwordError.textContent = "";
  passwordInput.classList.remove("invalid");
  return true;
}

emailInput.addEventListener("input", () => {
  if (emailInput.classList.contains("invalid")) validateEmail();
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

switchModeButton.addEventListener("click", () => {
  window.location.href = "signup.html";
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  setMessage("");

  const emailValid = validateEmail();
  const passwordValid = validatePassword();
  if (!emailValid || !passwordValid) return;

  setLoading(true);
  const email = emailInput.value.trim();
  const password = passwordInput.value;

  try {
    if (isSignUp) {
      const { data, error } = await supabaseClient.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: window.location.origin + window.location.pathname }
      });

      if (error) throw error;
      if (data.session) {
        setMessage("Account created. Redirecting...", "success");
        window.location.href = "dashboard.html";
      } else {
        setMessage("Account created. Check your email to confirm it.", "success");
      }
    } else {
      const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
      if (error) throw error;
      setMessage("Signed in successfully. Redirecting...", "success");
      window.location.href = "dashboard.html";
    }
  } catch (error) {
    setMessage(error.message || "Something went wrong. Please try again.", "error");
  } finally {
    setLoading(false);
  }
});

document.querySelectorAll("[data-provider]").forEach((button) => {
  button.addEventListener("click", async () => {
    const provider = button.dataset.provider;
    setMessage("");
    const { error } = await supabaseClient.auth.signInWithOAuth({
      provider,
      options: { redirectTo: window.location.origin + window.location.pathname }
    });
    if (error) setMessage(error.message, "error");
  });
});

supabaseClient.auth.getSession().then(({ data }) => {
  if (data.session) window.location.href = "dashboard.html";
});
