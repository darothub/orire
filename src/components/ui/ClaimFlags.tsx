import "./surfaces.css";

/** Why a proposed change needs the user's own check before it can be applied. */
export function ClaimFlags({ flags, skipped }: { flags?: string[]; skipped: boolean }) {
  if (!flags?.length) return null;
  return (
    <p className="or-claim-flags">
      <b>Check this claim.</b> {flags.join(" ")} {skipped ? "Skipped until you accept it." : "You accepted it."}
    </p>
  );
}
