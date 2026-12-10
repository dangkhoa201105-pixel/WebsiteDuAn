import type { ReactNode } from "react";
import AccountPortalShell from "./account-portal-shell";

export default function AccountLayout({ children }: { children: ReactNode }) {
	return <AccountPortalShell>{children}</AccountPortalShell>;
}
