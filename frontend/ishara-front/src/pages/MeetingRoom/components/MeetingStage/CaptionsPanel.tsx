import React, { useEffect } from "react";
import styles from "./MeetingStage.module.css";
import { getAvatarColor } from "../../../../utils/avatarColor";
import type { GetTileInfo } from "./TileInfoContext";
import type { CaptionLine } from "../../../../utils/captionSegments";

interface CaptionsPanelProps {
  isOpen: boolean;
  lines: CaptionLine[];
  /** The local viewer's identity — only used to label their own turns as "You". */
  localIdentity: string;
  getTileInfo: GetTileInfo;
  panelRef: React.RefObject<HTMLDivElement | null>;
}

/** Arabic captions align right (and render RTL); everything else aligns left. */
function isArabic(code: string | null | undefined): boolean {
  const c = (code ?? "").toUpperCase();
  return c === "EGY" || c.startsWith("AR");
}

interface CaptionRowProps {
  name: string;
  text: string;
  arabic: boolean;
  avatarUrl: string | null;
  colorBase: string;
  initial: string;
}

/**
 * One caption turn. Props are all primitives so `React.memo`'s shallow compare skips rows whose
 * values haven't changed — e.g. while one speaker keeps talking, only the growing last row
 * re-renders, not the whole list.
 */
const CaptionRow = React.memo(function CaptionRow({
  name,
  text,
  arabic,
  avatarUrl,
  colorBase,
  initial,
}: CaptionRowProps) {
  return (
    <div className={`${styles["message-row"]} ${arabic ? styles.right : styles.left}`}>
      <div className={styles.avatar} style={{ background: colorBase }}>
        {avatarUrl ? (
          <img src={avatarUrl} alt={name} className={styles["avatar-img"]} />
        ) : (
          initial
        )}
      </div>
      <div className={styles["message-content"]}>
        <span className={styles["sender-name"]}>{name}</span>
        <div className={styles["message-text"]} dir={arabic ? "rtl" : "ltr"}>
          {text}
        </div>
      </div>
    </div>
  );
});

/**
 * Presentational captions overlay (Google-Meet-style): one growing line per speaking turn,
 * aligned by spoken language — English on the left, Arabic on the right (RTL) — with the newest
 * line auto-scrolled into view. All grouping/identity logic lives upstream; this only renders.
 * Memoized so unrelated stage re-renders (active speaker, track changes) don't touch it.
 */
const CaptionsPanel = React.memo(function CaptionsPanel({
  isOpen,
  lines,
  localIdentity,
  getTileInfo,
  panelRef,
}: CaptionsPanelProps) {
  // Keep the newest line in view as captions roll in.
  useEffect(() => {
    const el = panelRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [lines, panelRef]);

  return (
    <div
      className={`${styles["captions-section"]} ${isOpen ? styles.active : ""}`}
      id="captionsPanel"
      ref={panelRef}
    >
      {lines.length === 0 ? (
        <div className={styles["captions-empty"]}>
          Live captions will appear here when participants speak.
        </div>
      ) : (
        lines.map((line) => {
          const arabic = isArabic(line.spokenLanguageCode);
          const isLocal = line.speakerIdentity === localIdentity;
          const { avatarUrl } = getTileInfo(line.speakerIdentity);
          const color = getAvatarColor(line.speakerIdentity);
          const name = isLocal ? "You" : line.speakerName || "Participant";
          const initial = (line.speakerName || "?").charAt(0).toUpperCase();
          return (
            <CaptionRow
              key={line.id}
              name={name}
              text={line.text}
              arabic={arabic}
              avatarUrl={avatarUrl}
              colorBase={color.base}
              initial={initial}
            />
          );
        })
      )}
    </div>
  );
});

export default CaptionsPanel;
