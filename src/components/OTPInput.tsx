"use client";
import { useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { FormControl, FormLabel } from "react-bootstrap";

type OTPInputProps = {
  code: string[];
  setCode: (value: string[]) => void;
  label?: string;
  labelClassName?: string;
  inputClassName?: string;
  resetKey?: number;
};

const extractOtpDigits = (
  prev: string,
  rawDigits: string,
  maxLen: number,
): string | null => {
  if (rawDigits.length <= maxLen) {
    return rawDigits;
  }

  if (prev.length > 0) {
    const diffLength = rawDigits.length - prev.length;

    // Ignore a single accidental extra keystroke when already full
    if (diffLength === 1 && prev.length === maxLen) {
      return null;
    }

    if (rawDigits.startsWith(prev) && diffLength >= 2) {
      return rawDigits.slice(prev.length, prev.length + maxLen);
    }

    if (rawDigits.endsWith(prev) && diffLength >= 2) {
      return rawDigits.slice(0, rawDigits.length - prev.length).slice(-maxLen);
    }

    // Handle mid-string insertion via longest common prefix + suffix
    let prefixLen = 0;
    while (
      prefixLen < prev.length &&
      prefixLen < rawDigits.length &&
      prev[prefixLen] === rawDigits[prefixLen]
    ) {
      prefixLen++;
    }

    let suffixLen = 0;
    while (
      suffixLen < prev.length - prefixLen &&
      suffixLen < rawDigits.length - prefixLen &&
      prev[prev.length - 1 - suffixLen] ===
        rawDigits[rawDigits.length - 1 - suffixLen]
    ) {
      suffixLen++;
    }

    const inserted = rawDigits.slice(prefixLen, rawDigits.length - suffixLen);
    if (inserted.length >= 2) {
      return inserted.slice(0, maxLen);
    }
  }

  return rawDigits.slice(-maxLen);
};

const OTPInput = ({
  code,
  setCode,
  inputClassName,
  label,
  labelClassName,
  resetKey = 0,
}: OTPInputProps) => {
  const rawId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [clearVersion, setClearVersion] = useState(0);

  const codeLength = code.length;
  const fullCode = code.join("");
  const inputInstanceKey = `${resetKey}-${clearVersion}`;
  const inputId = `otp-${rawId || "code"}-${inputInstanceKey}`;

  // Focus input on open/resend and scroll OTP section smoothly into view on mobile
  useEffect(() => {
    if (document.activeElement !== inputRef.current) {
      inputRef.current?.focus({ preventScroll: true });
    }
    const timer = setTimeout(() => {
      containerRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
      if (document.activeElement !== inputRef.current) {
        inputRef.current?.focus({ preventScroll: true });
      }
    }, 80);
    return () => clearTimeout(timer);
  }, [resetKey]);

  // Refocus when all digits are cleared externally (e.g. parent resets otpCode)
  useEffect(() => {
    if (code.every((c) => !c) && document.activeElement !== inputRef.current) {
      inputRef.current?.focus({ preventScroll: true });
    }
  }, [code]);

  const applyNewOtpDigits = (digits: string) => {
    const clean = digits.replace(/\D/g, "").slice(0, codeLength);
    setCode(Array.from({ length: codeLength }, (_, i) => clean[i] || ""));
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawDigits = e.target.value.replace(/\D/g, "");
    const nextDigits = extractOtpDigits(fullCode, rawDigits, codeLength);
    if (nextDigits === null) return;
    applyNewOtpDigits(nextDigits);
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pastedText = e.clipboardData.getData("text");
    const exactMatch = pastedText.match(new RegExp(`\\b\\d{${codeLength}}\\b`));
    const digits = exactMatch ? exactMatch[0] : pastedText.replace(/\D/g, "");
    if (!digits) return;
    applyNewOtpDigits(digits);
  };

  // Remount a fresh one-time-code input synchronously inside the user gesture so mobile keyboards
  // treat it as a brand-new field and suggest the latest SMS OTP again.
  const handleClearClick = () => {
    flushSync(() => {
      setClearVersion((prev) => prev + 1);
      setCode(Array(codeLength).fill(""));
    });
    inputRef.current?.focus({ preventScroll: true });
  };

  return (
    <div ref={containerRef}>
      {(label || fullCode.length > 0) && (
        <div className="d-flex justify-content-between align-items-center mb-2">
          {label ? (
            <FormLabel
              htmlFor={inputId}
              className={`mb-0 ${labelClassName || ""}`}
              style={{ cursor: "pointer" }}
            >
              {label} <span className="text-danger">*</span>
            </FormLabel>
          ) : (
            <span />
          )}
          {fullCode.length > 0 && (
            <button
              type="button"
              onClick={handleClearClick}
              className="btn btn-link p-0 fs-12 text-decoration-underline text-muted"
            >
              Clear OTP
            </button>
          )}
        </div>
      )}

      {/* Single visible standard input for 100% reliable mobile SMS keyboard autofill */}
      <FormControl
        key={inputInstanceKey}
        id={inputId}
        ref={inputRef}
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        name="otp"
        autoComplete="one-time-code"
        enterKeyHint="done"
        autoFocus
        data-otp-input="true"
        placeholder={`Enter ${codeLength}-digit OTP`}
        aria-label={label || `Enter ${codeLength}-digit OTP`}
        value={fullCode}
        onChange={handleChange}
        onPaste={handlePaste}
        className={`text-center fw-bold otp-single-input ${inputClassName || ""}`}
        style={{
          fontSize: "18px",
          letterSpacing: fullCode ? "0.45rem" : "normal",
          minHeight: "48px",
        }}
      />
    </div>
  );
};

export default OTPInput;
