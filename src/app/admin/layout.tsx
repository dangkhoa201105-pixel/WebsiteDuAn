import type { ReactNode } from "react";
import ManagementShell from "../management-shell";

export default function AdminLayout({ children }: { children: ReactNode }) {
	return <ManagementShell area="admin">{children}</ManagementShell>;
}
