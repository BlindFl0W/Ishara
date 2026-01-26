import { useEffect, useRef } from "react";

interface VideoStageProps {
  stream: MediaStream | null;
  isCamOn: boolean;
  isMicOn: boolean;
  isHandRaised: boolean;
  isCaptionsOpen: boolean;
  userName: string;
}

export default function VideoStage({
  stream,
  isCamOn,
  isMicOn,
  isHandRaised,
  isCaptionsOpen,
  userName,
}: VideoStageProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const captionsPanelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (videoRef.current && stream) {
      videoRef.current.srcObject = stream;
    }
  }, [stream]);

  // Scroll captions to bottom when opened
  useEffect(() => {
    if (isCaptionsOpen && captionsPanelRef.current) {
      setTimeout(() => {
        if (captionsPanelRef.current) {
          captionsPanelRef.current.scrollTop = captionsPanelRef.current.scrollHeight;
        }
      }, 100);
    }
  }, [isCaptionsOpen]);

  return (
    <div className="right-content">
      {/* 1. Video Section */}
      <div className="video-section">
        <video
          id="local-video"
          ref={videoRef}
          className={`video-feed ${!isCamOn ? "hidden" : ""}`}
          autoPlay
          playsInline
          muted
        />

        {/* Camera Off Placeholder */}
        {!isCamOn && (
          <div className="camera-placeholder" id="camera-placeholder">
            <div className="avatar-preview" id="placeholder-avatar">
              {userName.charAt(0).toUpperCase()}
            </div>
            <p>Your camera is off</p>
          </div>
        )}

        {/* Signing Active Badge */}
        <div className="badge-signing">
          <i className="fa-solid fa-hands-asl-interpreting"></i>
          <span>Signing Active</span>
        </div>

        {/* Hand Raised Badge */}
        <div
          className={`badge-hand-raised ${isHandRaised ? "visible" : ""}`}
          id="handRaisedBadge"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 20 20"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              d="M14.9998 9.16634V4.99967C14.9998 4.55765 14.8242 4.13372 14.5117 3.82116C14.1991 3.5086 13.7752 3.33301 13.3332 3.33301C12.8911 3.33301 12.4672 3.5086 12.1547 3.82116C11.8421 4.13372 11.6665 4.55765 11.6665 4.99967"
              stroke="#FAFBFC"
              strokeWidth="1.33333"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M11.6668 8.33366V3.33366C11.6668 2.89163 11.4912 2.46771 11.1787 2.15515C10.8661 1.84259 10.4422 1.66699 10.0002 1.66699C9.55814 1.66699 9.13421 1.84259 8.82165 2.15515C8.50909 2.46771 8.3335 2.89163 8.3335 3.33366V5.00033"
              stroke="#FAFBFC"
              strokeWidth="1.33333"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M8.33333 8.74967V4.99967C8.33333 4.55765 8.15774 4.13372 7.84518 3.82116C7.53262 3.5086 7.10869 3.33301 6.66667 3.33301C6.22464 3.33301 5.80072 3.5086 5.48816 3.82116C5.17559 4.13372 5 4.55765 5 4.99967V11.6663"
              stroke="#FAFBFC"
              strokeWidth="1.33333"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M14.9999 6.66667C14.9999 6.22464 15.1755 5.80072 15.4881 5.48816C15.8006 5.17559 16.2246 5 16.6666 5C17.1086 5 17.5325 5.17559 17.8451 5.48816C18.1577 5.80072 18.3333 6.22464 18.3333 6.66667V11.6667C18.3333 13.4348 17.6309 15.1305 16.3806 16.3807C15.1304 17.631 13.4347 18.3333 11.6666 18.3333H9.99992C7.66659 18.3333 6.24992 17.6167 5.00826 16.3833L2.00826 13.3833C1.72154 13.0658 1.56791 12.6501 1.57919 12.2225C1.59047 11.7948 1.7658 11.3878 2.06886 11.0858C2.37192 10.7838 2.77951 10.6099 3.20723 10.6002C3.63496 10.5904 4.05006 10.7455 4.36659 11.0333L5.83326 12.5"
              stroke="#FAFBFC"
              strokeWidth="1.33333"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span id="handRaisedText">{userName}</span>
        </div>

        {/* Participant Label */}
        <div className="participant-label">
          <span id="localParticipantName">You</span>
          <div className="mic-icon" id="mic-icon">
            {isMicOn ? (
              <svg
                width="16"
                height="16"
                viewBox="0 0 20 20"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M10 15.833V18.333"
                  stroke="#22C55E"
                  strokeWidth="1.33333"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M15.8332 8.33301V9.99967C15.8332 11.5468 15.2186 13.0305 14.1246 14.1245C13.0307 15.2184 11.5469 15.833 9.99984 15.833C8.45274 15.833 6.96901 15.2184 5.87505 14.1245C4.78109 13.0305 4.1665 11.5468 4.1665 9.99967V8.33301"
                  stroke="#22C55E"
                  strokeWidth="1.33333"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M12.5 4.16699C12.5 2.78628 11.3807 1.66699 10 1.66699C8.61929 1.66699 7.5 2.78628 7.5 4.16699V10.0003C7.5 11.381 8.61929 12.5003 10 12.5003C11.3807 12.5003 12.5 11.381 12.5 10.0003V4.16699Z"
                  stroke="#22C55E"
                  strokeWidth="1.33333"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            ) : (
              <svg
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M8.5 12.6665V14.6665"
                  stroke="#EF4444"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M10.6249 6.2265V3.33317C10.622 2.88408 10.4586 2.44897 10.1611 2.09791C9.86347 1.74685 9.44901 1.50028 8.98441 1.39789C8.51981 1.2955 8.03212 1.34326 7.59987 1.53348C7.16763 1.7237 6.81598 2.0453 6.60156 2.4465"
                  stroke="#EF4444"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M12.0061 11.2998C11.3127 11.9526 10.4291 12.3971 9.46726 12.5772C8.50539 12.7572 7.50838 12.6648 6.60232 12.3116C5.69626 11.9584 4.92184 11.3602 4.37702 10.5927C3.8322 9.82518 3.54143 8.92287 3.5415 7.99984V6.6665"
                  stroke="#EF4444"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M13.3804 8.81984C13.432 8.5492 13.458 8.2748 13.4583 7.99984V6.6665"
                  stroke="#EF4444"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M1.4165 1.3335L15.5832 14.6668"
                  stroke="#EF4444"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M6.375 6V8C6.37537 8.39531 6.5002 8.78164 6.73372 9.11022C6.96724 9.43879 7.29899 9.69487 7.68705 9.8461C8.07511 9.99733 8.50209 10.0369 8.91405 9.95991C9.32602 9.88288 9.70449 9.69268 10.0017 9.41333"
                  stroke="#EF4444"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}
          </div>
        </div>
      </div>

      {/* 2. Captions Section */}
      <div
        className={`captions-section ${isCaptionsOpen ? "active" : ""}`}
        id="captionsPanel"
        ref={captionsPanelRef}
      >
        <div className="message-row remote">
          <div className="avatar">A</div>
          <div className="message-content">
            <span className="sender-name">Ahmed Omar</span>
            <div className="message-text">
              shdbvk lsndkgn sdfbjbk sdb sdkjb sdjkb njdsgkb
            </div>
          </div>
        </div>
        <div className="message-row remote">
          <div className="avatar">A</div>
          <div className="message-content">
            <span className="sender-name">Ahmed Omar</span>
            <div className="message-text">
              shdbvk lsndkgn sdfbjbk sdb sdkjb sdjkb njdsgkb
            </div>
          </div>
        </div>
        <div className="message-row local">
          <div className="avatar local-avatar">Y</div>
          <div className="message-content">
            <span className="sender-name">You</span>
            <div className="message-text">
              sdljbf sd nsdklng sdg nskdlgn ksdlg sdkl ngsdl ngds
            </div>
          </div>
        </div>
        <div className="message-row remote">
          <div className="avatar">S</div>
          <div className="message-content">
            <span className="sender-name">Sarah Doe</span>
            <div className="message-text">
              Agreed, let's move forward with that plan.
            </div>
          </div>
        </div>
        <div className="message-row local">
          <div className="avatar local-avatar">Y</div>
          <div className="message-content">
            <span className="sender-name">You</span>
            <div className="message-text">
              Okay, I will update the timeline accordingly.
            </div>
          </div>
        </div>
        <div className="message-row remote">
          <div className="avatar">S</div>
          <div className="message-content">
            <span className="sender-name">Sarah Doe</span>
            <div className="message-text">
              Agreed, let's move forward with that plan.
            </div>
          </div>
        </div>
        <div className="message-row local">
          <div className="avatar local-avatar">Y</div>
          <div className="message-content">
            <span className="sender-name">You</span>
            <div className="message-text">
              Okay, I will update the timeline accordingly.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}