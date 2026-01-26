import { Link } from "react-router-dom";
import  "./JoinSettings.css";

interface JoinSettingsProps {
  displayName: string;
  setDisplayName: (name: string) => void;
  meetingCode: string;
  isJoinDisabled: boolean;
  isAudioEnabled: boolean;
  isVideoEnabled: boolean;
}

const JoinSettings = ({
  displayName,
  setDisplayName,
  meetingCode,
  isJoinDisabled,
  isAudioEnabled,
  isVideoEnabled,
}: JoinSettingsProps) => {
  return (
    <div className="join-options-card">
      <div className="card-header">
        <h2>Ready to join?</h2>
        <p>Check your settings below</p>
      </div>

      <div className="form-group">
        <label
          style={{
            display: "block",
            marginBottom: "8px",
            color: "#9ca3af",
            fontSize: "14px",
          }}
        >
          Display Name
        </label>
        <div className="input-wrapper">
          <input
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Enter your name"
          />
        </div>
      </div>

      <div className="device-settings">
        <div className="device-row">
          <i className="fa-solid fa-microphone"></i>
          <select defaultValue="Default Microphone">
            <option>Default Microphone</option>
            <option>External Mic (USB)</option>
          </select>
        </div>
        <div className="device-row">
          <i className="fa-solid fa-video"></i>
          <select defaultValue="FaceTime Camera">
            <option>FaceTime Camera</option>
            <option>OBS Virtual Camera</option>
          </select>
        </div>
      </div>

      <Link
        to={isJoinDisabled ? "#" : "/meeting-room"}
        state={{
          userName: displayName, // Passes the (possibly edited) name
          meetingCode: meetingCode,
          micOn: isAudioEnabled,
          camOn: isVideoEnabled,
        }} /* ⬅️ Sending data to next page */
        className={`btn btn--primary btn--full ${isJoinDisabled ? "disabled-link" : ""}`}
        onClick={(e) => {
          if (isJoinDisabled) e.preventDefault();
        }}
      >
        Join Now
      </Link>
    </div>
  );
};

export default JoinSettings;
