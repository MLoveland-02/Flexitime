import { clockIn, clockOut } from "@/app/dashboard/actions";
import { Button } from "./ui";

/**
 * Single toggling clock control: shows "Clock out" when a session is open,
 * "Clock in" otherwise — never both or neither (spec §1).
 */
export function ClockButton({ isClockedIn }: { isClockedIn: boolean }) {
  return (
    <form action={isClockedIn ? clockOut : clockIn}>
      <Button
        type="submit"
        size="md"
        variant={isClockedIn ? "danger" : "primary"}
        className="px-6 py-3 text-base font-bold"
      >
        {isClockedIn ? (
          <>
            <span className="mr-1 inline-block h-2 w-2 rounded-full bg-white/90" />
            Clock out
          </>
        ) : (
          "Clock in"
        )}
      </Button>
    </form>
  );
}
