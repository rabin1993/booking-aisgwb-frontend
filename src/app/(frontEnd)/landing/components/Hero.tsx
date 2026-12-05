"use client";

import dashboardImg from "@/assets/images/banner01.webp";
import qrImg from "@/assets/images/register-qr.webp";
import { useSettingsContext } from "@/context/useSettingsContext";
import Image from "next/image";
import { useMemo, useState, useSyncExternalStore } from "react";

const subscribe = () => () => {};

const Hero = () => {
  const { setting } = useSettingsContext();
  const mounted = useSyncExternalStore(
    subscribe,
    () => true,
    () => false
  );
  const [failedBannerSrc, setFailedBannerSrc] = useState<string | null>(null);

  const rawBannerSetting = mounted ? setting("general.home_banner") : "";

  const resolvedSettingSrc = useMemo(() => {
    if (!rawBannerSetting) return null;
    if (typeof rawBannerSetting === "object" && rawBannerSetting.src) {
      return String(rawBannerSetting.src);
    }
    if (typeof rawBannerSetting === "string") {
      const clean = rawBannerSetting.trim();
      if (!clean || clean === "null" || clean === "undefined") {
        return null;
      }
      if (
        clean.startsWith("http://") ||
        clean.startsWith("https://") ||
        clean.startsWith("data:") ||
        clean.startsWith("/")
      ) {
        return clean;
      }
      return `/${clean}`;
    }
    return null;
  }, [rawBannerSetting]);

  const activeSettingSrc =
    resolvedSettingSrc && failedBannerSrc !== resolvedSettingSrc
      ? resolvedSettingSrc
      : null;

  return (
    <section className="event-hero-bg bg-dark position-relative">
      {activeSettingSrc ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={activeSettingSrc}
          className="hero-banner-img img-fluid w-100"
          alt="AISGWB Banner"
          onError={() => setFailedBannerSrc(activeSettingSrc)}
        />
      ) : (
        <Image
          src={dashboardImg}
          className="hero-banner-img img-fluid w-100"
          alt="AISGWB Banner"
          priority
          unoptimized
        />
      )}
      <div className="reg-qr">
        <Image
          src={qrImg}
          alt="Registration For Annual Conference Pass QR Code"
          className="reg-qr-img"
          priority
          unoptimized
        />
        <h4>Registration For Annual Conference Pass</h4>
      </div>
    </section>
  );
};

export default Hero;
