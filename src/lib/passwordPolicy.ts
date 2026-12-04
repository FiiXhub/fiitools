export interface PasswordCheckItem {
  id: "minLength" | "upperLower" | "number" | "noEdgeSpaces";
  label: string;
  passed: boolean;
}

export interface PasswordValidationResult {
  checks: PasswordCheckItem[];
  allRequiredPassed: boolean;
  hasSymbol: boolean;
  strengthLevel: "empty" | "weak" | "valid" | "strong";
  strengthLabel: string;
  strengthPercent: number;
  errorMessage: string | null;
  confirmStatus: "empty" | "mismatch" | "match";
  confirmMessage: string | null;
}

export function validatePasswordWithConfirm(
  password: string,
  confirmPassword: string
): PasswordValidationResult {
  const minLength = password.length >= 8 && password.length <= 128;
  const upperLower = /[a-z]/.test(password) && /[A-Z]/.test(password);
  const number = /\d/.test(password);
  const noEdgeSpaces = password.length > 0 && password === password.trim();
  const hasSymbol = /[^a-zA-Z0-9\s]/.test(password);

  const checks: PasswordCheckItem[] = [
    { id: "minLength", label: "Minimal 8 karakter", passed: minLength },
    { id: "upperLower", label: "Huruf besar & huruf kecil (A–Z, a–z)", passed: upperLower },
    { id: "number", label: "Minimal 1 angka (0–9)", passed: number },
    { id: "noEdgeSpaces", label: "Tanpa spasi di awal atau akhir", passed: noEdgeSpaces },
  ];

  const passedCount = checks.filter((c) => c.passed).length;
  const allRequiredPassed = passedCount === checks.length;

  let strengthLevel: PasswordValidationResult["strengthLevel"] = "empty";
  let strengthLabel = "";
  let strengthPercent = 0;

  if (password.length > 0) {
    if (!allRequiredPassed) {
      strengthLevel = "weak";
      strengthLabel = "Belum Memenuhi Syarat";
      strengthPercent = Math.max(20, passedCount * 20);
    } else if (hasSymbol || password.length >= 12) {
      strengthLevel = "strong";
      strengthLabel = "Sangat Kuat";
      strengthPercent = 100;
    } else {
      strengthLevel = "valid";
      strengthLabel = "Memenuhi Syarat";
      strengthPercent = 78;
    }
  }

  let errorMessage: string | null = null;
  if (password.length > 0 && !allRequiredPassed) {
    if (!minLength) {
      errorMessage = "Kata sandi minimal 8 karakter (maksimal 128 karakter).";
    } else if (!noEdgeSpaces) {
      errorMessage = "Kata sandi tidak boleh diawali atau diakhiri spasi.";
    } else if (!upperLower) {
      errorMessage = "Kata sandi wajib menggabungkan huruf besar dan huruf kecil.";
    } else if (!number) {
      errorMessage = "Kata sandi wajib mengandung minimal 1 angka.";
    }
  }

  let confirmStatus: PasswordValidationResult["confirmStatus"] = "empty";
  let confirmMessage: string | null = null;
  if (confirmPassword.length > 0) {
    if (confirmPassword !== password) {
      confirmStatus = "mismatch";
      confirmMessage = "Konfirmasi kata sandi tidak cocok. Pastikan kedua isian identik.";
    } else {
      confirmStatus = "match";
      confirmMessage = allRequiredPassed
        ? "Kata sandi cocok dan memenuhi standar keamanan."
        : "Isian cocok, selesaikan syarat kata sandi di atas.";
    }
  }

  return {
    checks,
    allRequiredPassed,
    hasSymbol,
    strengthLevel,
    strengthLabel,
    strengthPercent,
    errorMessage,
    confirmStatus,
    confirmMessage,
  };
}
