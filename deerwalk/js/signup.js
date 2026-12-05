const SUPABASE_URL = "https://mckdrmiixvuhplcoewqb.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_QM8HB14Ze8CXzwRHK0CpWg_ogEL3AFk";
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

const form = document.querySelector("#signupForm");
const fullName = document.querySelector("#fullName");
const genderGroup = document.querySelector("#genderGroup");
const genderOptions = document.querySelectorAll('input[name="gender"]');
const email = document.querySelector("#email");
const password = document.querySelector("#password");
const confirmPassword = document.querySelector("#confirmPassword");
const accountTypeOptions = document.querySelectorAll('input[name="accountType"]');
const signupAccountType = document.querySelector("#signupAccountType");
const terms = document.querySelector("#termsAccepted");
const submitButton = document.querySelector("#submitButton");
const submitText = document.querySelector("#submitText");
const message = document.querySelector("#formMessage");
const signupTitle = document.querySelector("#signupTitle");
const signupSubtitle = document.querySelector("#signupSubtitle");
const signupSwitch = document.querySelector("#signupSwitch");
const verificationPanel = document.querySelector("#signupVerification");
const verificationForm = document.querySelector("#signupVerificationForm");
const verificationCode = document.querySelector("#signupVerificationCode");
const verificationCodeError = document.querySelector("#signupVerificationCodeError");
const verifySignupButton = document.querySelector("#verifySignupButton");
const verifySignupText = document.querySelector("#verifySignupText");
const resendSignupCode = document.querySelector("#resendSignupCode");
const verificationMessage = document.querySelector("#signupVerificationMessage");
let verificationEmail = "";
let verificationLoading = false;
let pendingSignupRole = sessionStorage.getItem("signupAccountType") || "patient";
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

function setError(input, errorElement, text) {
  errorElement.textContent = text;
  input.classList.toggle("invalid", Boolean(text));
  return !text;
}

function setVerificationMessage(text, type = "") {
  verificationMessage.textContent = text;
  verificationMessage.className = `form-message ${type}`.trim();
}

async function getAccountRole(userId) {
  const { data: profile, error } = await supabaseClient
    .from("profiles")
    .select("account_role")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;
  return profile?.account_role || null;
}

function showSignupVerification(targetEmail) {
  verificationEmail = targetEmail;
  form.hidden = true;
  signupSwitch.hidden = true;
  message.textContent = "";
  signupTitle.textContent = "Verify your email";
  signupSubtitle.textContent = `Enter the six-digit code sent to ${targetEmail}.`;
  verificationPanel.hidden = false;
  verificationCode.focus();
}

function finishStaffSignup() {
  sessionStorage.removeItem("signupEmail");
  sessionStorage.removeItem("signupAccountType");
  verificationPanel.hidden = true;
  form.hidden = true;
  signupSwitch.hidden = false;
  signupTitle.textContent = "Staff request submitted";
  signupSubtitle.textContent = "Your email is registered. Staff access is pending hospital administrator approval.";
  setMessage("You can sign in as a Patient / User while your staff request is being reviewed.", "success");
}

async function verifySignupEmail(event) {
  event.preventDefault();
  if (verificationLoading) return;
  const token = verificationCode.value.trim();
  setVerificationMessage("");
  if (!verificationEmail) {
    setVerificationMessage("Create your account first to request a verification code.", "error");
    return;
  }
  if (!/^\d{6}$/.test(token)) {
    setError(verificationCode, verificationCodeError, "Enter the six-digit code from your email.");
    return;
  }

  verificationLoading = true;
  verifySignupButton.disabled = true;
  resendSignupCode.disabled = true;
  verifySignupText.textContent = "Verifying...";
  try {
    const { data, error } = await supabaseClient.auth.verifyOtp({
      email: verificationEmail,
      token,
      type: "signup"
    });
    if (error) throw error;
    sessionStorage.removeItem("signupEmail");
    if (pendingSignupRole === "hospital_staff") {
      if (data.session && await getAccountRole(data.session.user.id) === "staff") {
        sessionStorage.removeItem("signupAccountType");
        window.location.href = "dashboard.html";
        return;
      }
      if (data.session) {
        const { error: signOutError } = await supabaseClient.auth.signOut();
        if (signOutError) throw signOutError;
      }
      await finishStaffSignup();
      return;
    }
    if (!data.session) {
      sessionStorage.removeItem("signupAccountType");
      setVerificationMessage("Email verified. Sign in to continue.", "success");
      window.location.href = "login.html";
      return;
    }
    sessionStorage.removeItem("signupAccountType");
    setVerificationMessage("Email verified. Opening your dashboard...", "success");
    window.location.href = "dashboard.html";
  } catch (error) {
    setVerificationMessage(error.message || "Could not verify this code.", "error");
  } finally {
    verificationLoading = false;
    verifySignupButton.disabled = false;
    resendSignupCode.disabled = false;
    verifySignupText.textContent = "Verify and create account";
  }
}

async function resendSignupVerificationCode() {
  if (verificationLoading) return;
  if (!verificationEmail) {
    setVerificationMessage("Create your account first to request a verification code.", "error");
    return;
  }

  verificationLoading = true;
  verifySignupButton.disabled = true;
  resendSignupCode.disabled = true;
  setVerificationMessage("");
  try {
    const { error } = await supabaseClient.auth.resend({
      type: "signup",
      email: verificationEmail
    });
    if (error) throw error;
    setVerificationMessage("A new verification code has been sent.", "success");
  } catch (error) {
    setVerificationMessage(error.message || "Could not resend the verification code.", "error");
  } finally {
    verificationLoading = false;
    verifySignupButton.disabled = false;
    resendSignupCode.disabled = false;
  }
}

document.querySelector("#togglePassword").addEventListener("click", (event) => {
  const showing = password.type === "text";
  password.type = showing ? "password" : "text";
  confirmPassword.type = showing ? "password" : "text";
  event.currentTarget.innerHTML = `<i class="fa-solid ${showing ? "fa-eye-slash" : "fa-eye"}" aria-hidden="true"></i>`;
  event.currentTarget.setAttribute("aria-label", showing ? "Show password" : "Hide password");
});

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
  const strengthColors = ["", "#e45858", "#ed9148", "#e4c84e", "#35a9f5"];
  const isAcceptable = score >= 2;
  const strengthMeter = document.querySelector(".password-strength");
  strengthMeter.dataset.strength = String(score);
  strengthMeter.setAttribute("aria-valuenow", String(score));
  [...strengthMeter.children].forEach((bar, index) => {
    bar.style.backgroundColor = index < score ? strengthColors[score] : "";
  });
  if (isAcceptable) {
    password.classList.remove("invalid");
    document.querySelector("#passwordError").textContent = "";
  }
}

password.addEventListener("input", updatePasswordRequirements);
verificationCode.addEventListener("input", () => {
  verificationCode.value = verificationCode.value.replace(/\D/g, "").slice(0, 6);
  setError(verificationCode, verificationCodeError, "");
});
verificationForm.addEventListener("submit", verifySignupEmail);
resendSignupCode.addEventListener("click", resendSignupVerificationCode);
const pendingSignupEmail = sessionStorage.getItem("signupEmail");
if (pendingSignupEmail) showSignupVerification(pendingSignupEmail);

accountTypeOptions.forEach((option) => option.addEventListener("change", () => {
  const isHospitalStaff = option.value === "hospital_staff" && option.checked;
  signupAccountType.classList.toggle("role-staff", isHospitalStaff);
  signupAccountType.classList.toggle("role-patient", !isHospitalStaff);
  document.body.classList.toggle("staff-signup-page", isHospitalStaff);
  document.body.classList.toggle("user-signup-page", !isHospitalStaff);
  document.querySelector("#staffSignupNotice").hidden = !isHospitalStaff;
  genderGroup.hidden = isHospitalStaff;
  if (isHospitalStaff) {
    genderOptions.forEach((genderOption) => { genderOption.checked = false; });
  }
}));

const requestedAccountType = new URLSearchParams(window.location.search).get("accountType");
if (requestedAccountType === "staff") {
  const staffOption = document.querySelector('input[name="accountType"][value="hospital_staff"]');
  staffOption.checked = true;
  staffOption.dispatchEvent(new Event("change"));
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  setMessage("");

  const nameValid = setError(fullName, document.querySelector("#nameError"), fullName.value.trim().length >= 2 ? "" : "Enter your full name.");
  const emailValid = setError(email, document.querySelector("#emailError"), /^\S+@\S+\.\S+$/.test(email.value.trim()) ? "" : "Enter a valid email address.");
  updatePasswordRequirements();
  const passwordScore = Number(document.querySelector(".password-strength").dataset.strength);
  const passwordValid = setError(password, document.querySelector("#passwordError"), passwordScore >= 2 ? "" : "Choose a stronger password.");
  const confirmValid = setError(confirmPassword, document.querySelector("#confirmError"), confirmPassword.value === password.value && confirmPassword.value ? "" : "Passwords do not match.");
  const selectedAccountType = document.querySelector('input[name="accountType"]:checked').value;
  const isHospitalStaff = selectedAccountType === "hospital_staff";

  if (!terms.checked) {
    setMessage("Please accept the Terms & Conditions to continue.", "error");
  }
  if (!nameValid || !emailValid || !passwordValid || !confirmValid || !terms.checked) return;

  submitButton.disabled = true;
  submitText.textContent = "Creating account...";

  try {
    const { data, error } = await supabaseClient.auth.signUp({
      email: email.value.trim(),
      password: password.value,
      options: {
        data: {
          full_name: fullName.value.trim(),
          gender: isHospitalStaff
            ? null
            : document.querySelector('input[name="gender"]:checked')?.value || null,
          requested_account_type: selectedAccountType,
          requested_hospital_name: null
        }
      }
    });

    if (error) throw error;
    pendingSignupRole = selectedAccountType;
    sessionStorage.setItem("signupAccountType", pendingSignupRole);
    if (data.session) {
      if (isHospitalStaff) {
        if (await getAccountRole(data.session.user.id) === "staff") {
          sessionStorage.removeItem("signupAccountType");
          window.location.href = "dashboard.html";
        } else {
          const { error: signOutError } = await supabaseClient.auth.signOut();
          if (signOutError) throw signOutError;
          finishStaffSignup();
        }
      } else {
        sessionStorage.removeItem("signupEmail");
        sessionStorage.removeItem("signupAccountType");
        setMessage("Account created. Redirecting...", "success");
        window.location.href = "dashboard.html";
      }
    } else {
      const signupEmail = email.value.trim().toLowerCase();
      sessionStorage.setItem("signupEmail", signupEmail);
      showSignupVerification(signupEmail);
    }
  } catch (error) {
    setMessage(error.message || "Could not create your account.", "error");
  } finally {
    submitButton.disabled = false;
    submitText.textContent = "Create account";
  }
});
