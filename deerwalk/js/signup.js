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
const hospitalNameGroup = document.querySelector("#hospitalNameGroup");
const hospitalName = document.querySelector("#hospitalName");
const terms = document.querySelector("#termsAccepted");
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

function setError(input, errorElement, text) {
  errorElement.textContent = text;
  input.classList.toggle("invalid", Boolean(text));
  return !text;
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
  const isStrong = metRules === 5;
  const strengthMeter = document.querySelector(".password-strength");
  strengthMeter.dataset.strength = String(score);
  strengthMeter.setAttribute("aria-valuenow", String(score));
  if (isStrong) {
    password.classList.remove("invalid");
    document.querySelector("#passwordError").textContent = "";
  }
}

password.addEventListener("input", updatePasswordRequirements);

accountTypeOptions.forEach((option) => option.addEventListener("change", () => {
  const isHospitalStaff = option.value === "hospital_staff" && option.checked;
  signupAccountType.classList.toggle("role-staff", isHospitalStaff);
  signupAccountType.classList.toggle("role-patient", !isHospitalStaff);
  document.body.classList.toggle("staff-signup-page", isHospitalStaff);
  document.body.classList.toggle("user-signup-page", !isHospitalStaff);
  hospitalNameGroup.hidden = !isHospitalStaff;
  hospitalName.required = isHospitalStaff;
  genderGroup.hidden = isHospitalStaff;
  if (!isHospitalStaff) {
    hospitalName.value = "";
    document.querySelector("#hospitalNameError").textContent = "";
    hospitalName.classList.remove("invalid");
  } else {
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
  const passwordValid = setError(password, document.querySelector("#passwordError"), Object.values(passwordRules).every((passes) => passes(password.value)) ? "" : "Choose a stronger password.");
  const confirmValid = setError(confirmPassword, document.querySelector("#confirmError"), confirmPassword.value === password.value && confirmPassword.value ? "" : "Passwords do not match.");
  const selectedAccountType = document.querySelector('input[name="accountType"]:checked').value;
  const isHospitalStaff = selectedAccountType === "hospital_staff";
  const hospitalNameValid = !isHospitalStaff || setError(
    hospitalName,
    document.querySelector("#hospitalNameError"),
    hospitalName.value.trim().length >= 2 ? "" : "Enter your hospital or clinic name."
  );

  if (!terms.checked) {
    setMessage("Please accept the Terms & Conditions to continue.", "error");
  }
  if (!nameValid || !emailValid || !passwordValid || !confirmValid || !hospitalNameValid || !terms.checked) return;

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
          requested_hospital_name: isHospitalStaff ? hospitalName.value.trim() : null
        }
      }
    });

    if (error) throw error;
    if (data.session) {
      setMessage("Account created. Redirecting...", "success");
      window.location.href = "dashboard.html";
    } else {
      sessionStorage.setItem("signupEmail", email.value.trim());
      window.location.href = "verify-email.html";
    }
  } catch (error) {
    setMessage(error.message || "Could not create your account.", "error");
  } finally {
    submitButton.disabled = false;
    submitText.textContent = "Create account";
  }
});
