import PageBreadcrumb from "@/components/PageBreadcrumb";
import { Metadata } from "next";
import DashboardStats from "./components/DashboardStats";

export const metadata: Metadata = { title: "Admin Dashboard" };

const Page = () => {
  return (
    <>
      <PageBreadcrumb title="Overview" subtitle="Dashboard" />

      <DashboardStats />
    </>
  );
};

export default Page;
