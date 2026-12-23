import type { ComponentProps } from "react";
import type { StaffMember } from "@/lib/college";

export function StaffSelect({ staff, empty, ...props }: ComponentProps<"select"> & { staff: StaffMember[]; empty: string }) {
  return (
    <select {...props} className="field">
      <option value="">{empty}</option>
      {staff.map(({ email, name }) => (
        <option key={email} value={email}>
          {name ? `${name} (${email})` : email}
        </option>
      ))}
    </select>
  );
}
