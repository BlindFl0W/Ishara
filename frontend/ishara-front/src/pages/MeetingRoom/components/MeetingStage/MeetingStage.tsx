import React from "react";
import styles from "./MeetingStage.module.css";
import { MIC_ON_SVG, MIC_OFF_SVG, Raise_Hand_SVG } from "../MeetingIcons";

interface MeetingStageProps {
  isDimmed: boolean;
  isCamOn: boolean;
  localVideoRef: React.RefObject<HTMLVideoElement | null>;
  camPlaceholderRef: React.RefObject<HTMLDivElement | null>;
  displayName: string;
  isMicOn: boolean;
  isHandRaised: boolean;
  isCaptionsOpen: boolean;
  captionsPanelRef: React.RefObject<HTMLDivElement | null>;
}

export default function MeetingStage({
  isDimmed,
  isCamOn,
  localVideoRef,
  camPlaceholderRef,
  displayName,
  isMicOn,
  isHandRaised,
  isCaptionsOpen,
  captionsPanelRef,
}: MeetingStageProps) {
  return (
    <div
      className={`${styles["video-stage"]} ${isDimmed ? styles.dimmed : ""}`}
    >
      <div className={styles["video-section"]}>
        {/* Local Video */}
        <video
          id="local-video"
          // Correct version after CSS Modules
          className={`${styles["video-feed"]} ${isCamOn ? "" : styles.hidden}`}
          autoPlay
          playsInline
          muted
          ref={localVideoRef}
        />

        {/* Camera Placeholder */}
        <div
          className={`${styles["camera-placeholder"]} ${isCamOn ? styles.hidden : ""}`}
          id="camera-placeholder"
          ref={camPlaceholderRef}
        >
          <div className={styles["avatar-preview"]} id="placeholder-avatar">
            {displayName.charAt(0).toUpperCase()}
          </div>
          <p>Your camera is off</p>
        </div>

        {/* Signing Badge */}
        <div className={styles["badge-signing"]}>
          <i className="fa-solid fa-hands-asl-interpreting"></i>
          <span>Signing Active</span>
        </div>

        {/* Hand Raised Badge */}
        <div
          className={`${styles["badge-hand-raised"]} ${isHandRaised ? styles.visible : ""}`}
        >
          {Raise_Hand_SVG}

          <span id="handRaisedText">{displayName}</span>
        </div>

        {/* Participant Label */}
        <div className={styles["participant-label"]}>
          <span id="localParticipantName">{displayName}</span>
          <div className={styles["mic-icon"]} id="mic-icon">
            {/* SVG unchanged */}
            {isMicOn ? MIC_ON_SVG : MIC_OFF_SVG}{" "}
          </div>
        </div>
      </div>

      {/* Captions Section */}
      <div
        className={`${styles["captions-section"]} ${isCaptionsOpen && styles.active}`}
        id="captionsPanel"
        ref={captionsPanelRef}
      >
        {/* static messages kept exactly */}
        <div className={`${styles["message-row"]} ${styles.remote}`.trim()}>
          <div className={styles["avatar"]}>A</div>
          <div className={styles["message-content"]}>
            <span className={styles["sender-name"]}>Ahmed Omar</span>
            <div className={styles["message-text"]}>
              shdbvk lsndkgn sdfbjbk sdb sdkjb sdjkb njdsgkb
            </div>
          </div>
        </div>

        <div className={`${styles["message-row"]} ${styles.remote}`}>
          <div className={styles["avatar"]}>A</div>
          <div className={styles["message-content"]}>
            <span className={styles["sender-name"]}>Ahmed Omar</span>
            <div className={styles["message-text"]}>
              shdbvk lsndkgn sdfbjbk sdb sdkjb sdjkb njdsgkb
            </div>
          </div>
        </div>

        <div className={`${styles["message-row"]} ${styles.local}`}>
          <div className={`${styles.avatar} ${styles["local-avatar"]}`}>
            {displayName.charAt(0).toUpperCase()}{" "}
          </div>

          <div className={styles["message-content"]}>
            <span className={styles["sender-name"]}>You</span>
            <div className={styles["message-text"]}>
              sdljbf sd nsdklng sdg nskdlgn ksdlg sdkl ngsdl ngds
            </div>
          </div>
        </div>

        {/* <!-- NEW Message 4 --> */}
        <div className={`${styles["message-row"]} ${styles.remote}`}>
          <div className={styles["avatar"]}>S</div>

          <div className={styles["message-content"]}>
            <span className={styles["sender-name"]}>Sarah Doe</span>
            <div className={styles["message-text"]}>
              Agreed, let's move forward with that plan.
            </div>
          </div>
        </div>

        {/* <!-- NEW Message 5 --> */}
        <div className={`${styles["message-row"]} ${styles.local}`}>
          <div className={`${styles.avatar} ${styles["local-avatar"]}`}>
            {displayName.charAt(0).toUpperCase()}{" "}
          </div>

          <div className={styles["message-content"]}>
            <span className={styles["sender-name"]}>You</span>
            <div className={styles["message-text"]}>
              Okay, I will update the timeline accordingly.
            </div>
          </div>
        </div>

        {/* <!-- NEW Message 6 --> */}
        <div className={`${styles["message-row"]} ${styles.remote}`}>
          <div className={styles["avatar"]}>S</div>
          <div className={styles["message-content"]}>
            <span className={styles["sender-name"]}>Sarah Doe</span>
            <div className={styles["message-text"]}>
              Agreed, let's move forward with that plan.
            </div>
          </div>
        </div>

        {/* <!-- NEW Message 7 --> */}
        <div className={`${styles["message-row"]} ${styles.local}`}>
          <div className={`${styles.avatar} ${styles["local-avatar"]}`}>
            {displayName.charAt(0).toUpperCase()}
          </div>
          <div className={styles["message-content"]}>
            <span className={styles["sender-name"]}>You</span>
            <div className={styles["message-text"]}>
              Okay, I will update the timeline accordingly.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
