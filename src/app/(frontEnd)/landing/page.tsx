import type { Metadata } from "next";
import { META_DATA } from "@/config/constants";
import LandingClient from "./components/LandingClient";

export const metadata: Metadata = {
  title: {
    absolute: META_DATA.description,
  },
};

const Landing = () => {
  return <LandingClient />;
};

export default Landing;

