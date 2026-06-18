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

/**
 * Presentational captions overlay (Google-Meet-style): one growing line per speaking turn,
 * aligned by spoken language — English on the left, Arabic on the right (RTL) — with the newest
 * line auto-scrolled into view. All grouping/identity logic lives upstream; this only renders.
 */
export default function CaptionsPanel({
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
          return (
            <div
              key={line.id}
              className={`${styles["message-row"]} ${arabic ? styles.right : styles.left}`}
            >
              <div className={styles.avatar} style={{ background: color.base }}>
                {avatarUrl ? (
                  <img src={avatarUrl} alt={name} className={styles["avatar-img"]} />
                ) : (
                  (line.speakerName || "?").charAt(0).toUpperCase()
                )}
              </div>
              <div className={styles["message-content"]}>
                <span className={styles["sender-name"]}>{name}</span>
                <div className={styles["message-text"]} dir={arabic ? "rtl" : "ltr"}>
                  {line.text}
                </div>
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}
