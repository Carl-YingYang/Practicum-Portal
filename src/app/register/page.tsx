import type { Metadata } from "next";
import { RegistrationScreen } from "@/components/portal/auth/registration-screen";

export const metadata: Metadata = {
  title: "Register | Practo Practicum Management",
  description:
    "Register your student or company supervisor account for the practicum program.",
  robots: { index: false },
};

export default function RegisterPage() {
  return <RegistrationScreen />;
}
