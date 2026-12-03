"use client";
import { useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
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

    // Ignore a single extra keystroke when already full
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
  webOtpKey = 0,
}: OTPInputProps) => {
  const baseId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const hadDigitsRef = useRef(false);
  const [webOtpAttempt, setWebOtpAttempt] = useState(0);
  const [clearVersion, setClearVersion] = useState(0);
  const [isFocused, setIsFocused] = useState(false);

  const codeLength = code.length;
  const fullCode = code.join("");
  const inputInstanceKey = `${resetKey}-${clearVersion}`;
  const inputId = `${baseId}-${inputInstanceKey}`;

  // Focus input on open/resend and scroll OTP section smoothly into view on mobile
  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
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
    let rearmTimer: ReturnType<typeof setTimeout> | undefined;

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
        // Re-arm after a brief delay so any newer incoming SMS also updates the OTP box
        rearmTimer = setTimeout(() => {
          setWebOtpAttempt((prev) => prev + 1);
        }, 1500);
      })
      .catch(() => {
        // Ignore AbortError or unsupported/timeout errors
      });

    return () => {
      if (rearmTimer) clearTimeout(rearmTimer);
      abortController.abort();
    };
  }, [codeLength, setCode, resetKey, webOtpKey, clearVersion, webOtpAttempt]);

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

  // Remount a fresh one-time-code input synchronously inside the user gesture so mobile keyboards
  // treat it as a brand-new field and suggest the latest SMS OTP again.
  const handleClearClick = () => {
    hadDigitsRef.current = false;
    flushSync(() => {
      setClearVersion((prev) => prev + 1);
      setCode(Array(codeLength).fill(""));
    });
    inputRef.current?.focus({ preventScroll: true });
  };

  const activeIndex = Math.min(fullCode.length, codeLength - 1);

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

      <div
        className="position-relative"
        onClick={handleContainerClick}
        style={{ cursor: "text" }}
      >
        {/* Single unified input remounted on reset/clear for reliable iOS & Android SMS re-suggestion */}
        <input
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
            padding: 0,
            margin: 0,
            border: 0,
            outline: "none",
            boxSizing: "border-box",
            opacity: 0.01,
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
                  flex: "1 1 0%",
                  fontSize: "16px",
                  minWidth: 0,
                  minHeight: "42px",
                  userSelect: "none",
                }}
              >
                {digit || (isSlotActive ? <span className="otp-caret" /> : null)}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default OTPInput;
