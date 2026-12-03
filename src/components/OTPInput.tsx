"use client";
import { useEffect, useRef, useState } from "react";
import { FormLabel } from "react-bootstrap";

type OTPInputProps = {
  code: string[];
  setCode: (value: string[]) => void;
  label?: string;
  labelClassName?: string;
  inputClassName?: string;
  resetKey?: number;
  webOtpKey?: number;
};

const OTPInput = ({
  code,
  setCode,
  inputClassName,
  label,
  labelClassName,
  resetKey = 0,
  webOtpKey = 0,
}: OTPInputProps) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const hadDigitsRef = useRef(false);
  const [webOtpAttempt, setWebOtpAttempt] = useState(0);
  const [isFocused, setIsFocused] = useState(false);

  const codeLength = code.length;
  const fullCode = code.join("");

  // Focus input and scroll OTP section smoothly into view on mobile when opened or resent
  useEffect(() => {
    const timer = setTimeout(() => {
      containerRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
      inputRef.current?.focus({ preventScroll: true });
    }, 80);
    return () => clearTimeout(timer);
  }, [resetKey]);

  // Refocus & re-arm WebOTP when all digits are cleared
  useEffect(() => {
    const allEmpty = code.every((c) => !c);
    if (!allEmpty) {
      hadDigitsRef.current = true;
      return;
    }

    inputRef.current?.focus({ preventScroll: true });
    if (hadDigitsRef.current) {
      hadDigitsRef.current = false;
      setWebOtpAttempt((prev) => prev + 1);
    }
  }, [code]);

  // WebOTP API for automatic SMS OTP fill on supported mobile browsers (e.g. Android Chrome)
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      !("OTPCredential" in window) ||
      !navigator.credentials?.get
    ) {
      return;
    }

    const abortController = new AbortController();

    (
      navigator.credentials as {
        get: (opts: unknown) => Promise<{ code?: string } | null>;
      }
    )
      .get({
        otp: { transport: ["sms"] },
        signal: abortController.signal,
      })
      .then((otp) => {
        if (!otp?.code) return;
        const digits = String(otp.code)
          .replace(/\D/g, "")
          .slice(0, codeLength);
        if (!digits) return;

        setCode(Array.from({ length: codeLength }, (_, i) => digits[i] || ""));
      })
      .catch(() => {
        // Ignore AbortError or unsupported/timeout errors
      });

    return () => {
      abortController.abort();
    };
  }, [codeLength, setCode, resetKey, webOtpKey, webOtpAttempt]);

  const applyNewOtpDigits = (digits: string) => {
    const clean = digits.replace(/\D/g, "").slice(0, codeLength);
    setCode(Array.from({ length: codeLength }, (_, i) => clean[i] || ""));
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawDigits = e.target.value.replace(/\D/g, "");

    // Normal typing / deleting within codeLength
    if (rawDigits.length <= codeLength) {
      applyNewOtpDigits(rawDigits);
      return;
    }

    // If box already held digits and a NEW SMS autofill was inserted/appended on mobile keyboard,
    // extract the new OTP digits rather than keeping the old code or truncating.
    if (fullCode.length > 0) {
      const diffLength = rawDigits.length - fullCode.length;

      // Single extra keystroke when already full -> ignore
      if (diffLength === 1 && fullCode.length === codeLength) {
        return;
      }

      if (rawDigits.startsWith(fullCode) && diffLength >= 2) {
        applyNewOtpDigits(rawDigits.slice(fullCode.length));
        return;
      }

      if (rawDigits.endsWith(fullCode) && diffLength >= 2) {
        applyNewOtpDigits(
          rawDigits.slice(0, rawDigits.length - fullCode.length),
        );
        return;
      }
    }

    // Fallback: use the latest codeLength digits
    applyNewOtpDigits(rawDigits.slice(-codeLength));
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pastedText = e.clipboardData.getData("text");
    const exactMatch = pastedText.match(new RegExp(`\\b\\d{${codeLength}}\\b`));
    const digits = exactMatch ? exactMatch[0] : pastedText.replace(/\D/g, "");
    if (!digits) return;
    applyNewOtpDigits(digits);
  };

  const handleContainerClick = () => {
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    const len = el.value.length;
    try {
      el.setSelectionRange(len, len);
    } catch {
      // Ignore if input type does not support selection range
    }
  };

  const activeIndex = Math.min(fullCode.length, codeLength - 1);

  return (
    <div ref={containerRef}>
      {label && (
        <FormLabel
          className={labelClassName}
          onClick={handleContainerClick}
          style={{ cursor: "pointer" }}
        >
          {label} <span className="text-danger">*</span>
        </FormLabel>
      )}

      <div
        className="position-relative"
        onClick={handleContainerClick}
        style={{ cursor: "text" }}
      >
        {/* Single unified input for reliable iOS Safari & Android Gboard SMS OTP autofill */}
        <input
          ref={inputRef}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          name="otp"
          autoComplete="one-time-code"
          aria-label={label || "Enter OTP verification code"}
          value={fullCode}
          onChange={handleChange}
          onPaste={handlePaste}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          className="otp-hidden-overlay-input"
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            border: 0,
            outline: "none",
            background: "transparent",
            color: "transparent",
            caretColor: "transparent",
            fontSize: "16px",
            zIndex: 2,
          }}
        />

        {/* Visual OTP digit boxes */}
        <div className="d-flex gap-2 two-factor" aria-hidden="true">
          {code.map((digit, idx) => {
            const isSlotActive = isFocused && idx === activeIndex;
            return (
              <div
                key={idx}
                className={`form-control text-center d-flex align-items-center justify-content-center fw-semibold ${
                  isSlotActive ? "otp-slot-active" : ""
                } ${inputClassName || ""}`}
                style={{
                  fontSize: "16px",
                  minWidth: 0,
                  minHeight: "42px",
                  userSelect: "none",
                }}
              >
                {digit || (
                  isSlotActive ? <span className="otp-caret" /> : null
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default OTPInput;
