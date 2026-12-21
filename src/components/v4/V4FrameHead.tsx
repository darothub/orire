import { StudioRevisionHistory } from "./CvRevisionHistory";

/** The Studio keeps its own tools and title, independent of Copilot. */
export function V4FrameHead({ subtitle }: { subtitle: string }) {
  return (
    <header className="v4-frame-head">
      <div>
        <h1>CV Studio</h1>
        <p>{subtitle}</p>
      </div>
      <StudioRevisionHistory />
    </header>
  );
}
