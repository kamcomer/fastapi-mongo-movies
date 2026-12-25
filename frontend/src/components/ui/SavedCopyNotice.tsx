import React, { useState } from "react";
import styles from "../../styles/components/ui/SavedCopyNotice.module.css";
import { switchToLive, useSourceState } from "../../services/dataSource";

/** Tells visitors when they are browsing the saved copy, and offers live data once it is up. */
const SavedCopyNotice: React.FC = () => {
  const { source, liveReady } = useSourceState();
  const [hiddenWhen, setHiddenWhen] = useState<string | null>(null);

  // A notice closed while the server was waking up comes back once it is ready.
  const stage = liveReady ? "ready" : "waking";
  if (source !== "saved" || hiddenWhen === stage) return null;

  return (
    <div className={styles.notice} role="status">
      <span>
        {liveReady
          ? "The live server is awake."
          : "Showing a saved selection of movies. The live server is asleep or offline."}
      </span>
      {liveReady && (
        <button className={styles.switch} onClick={switchToLive}>
          See all movies
        </button>
      )}
      <button
        className={styles.close}
        onClick={() => setHiddenWhen(stage)}
        aria-label="Hide this notice"
      >
        ×
      </button>
    </div>
  );
};

export default SavedCopyNotice;
