import type { ReactNode } from "react";
import ManagementShell from "../management-shell";

export default function StaffLayout({ children }: { children: ReactNode }) {
	return <ManagementShell area="staff">{children}</ManagementShell>;
}
