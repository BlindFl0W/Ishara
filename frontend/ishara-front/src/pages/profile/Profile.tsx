// Profile.tsx
import React, { useState, useRef } from "react";
import styles from "./Profile.module.css";

interface ProfileData {
  fullName: string;
  email: string;
  bio: string;
  role: string;
  org: string;
}

export default function Profile() {
  const [savedData, setSavedData] = useState<ProfileData>({
    fullName: "Ziad",
    email: "ziad@example.com",
    bio: "Passionate about accessible technology and bridging communication gaps.",
    role: "Product Designer",
    org: "Ishara",
  });

  const [formData, setFormData] = useState<ProfileData>(savedData);
  const [avatarSrc, setAvatarSrc] = useState<string | null>(null);
  const [isAvatarDirty, setIsAvatarDirty] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [saveStatus, setSaveStatus] = useState("Save Changes");

  const isDataDirty = JSON.stringify(formData) !== JSON.stringify(savedData);
  const isDirty = isDataDirty || isAvatarDirty;

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    const { id, value } = e.target;
    setFormData((prev) => ({ ...prev, [id]: value }));
  };

  const handleAvatarClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      const reader = new FileReader();
      reader.onload = (ev) => {
        if (ev.target?.result) {
          setAvatarSrc(ev.target.result as string);
          setIsAvatarDirty(true);
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setSavedData(formData);
    setIsAvatarDirty(false);
    setSaveStatus("Saved!");
    setTimeout(() => setSaveStatus("Save Changes"), 2000);
  };

  const handleCancel = () => {
    setFormData(savedData);
    setIsAvatarDirty(false);
    setAvatarSrc(null);
  };

  const getInputClass = (val: string) => {
    return val.trim() !== "" ? styles["filled"] : "";
  };

  const getInitials = (name: string) => {
    return name.trim().length > 0 ? name.charAt(0).toUpperCase() : "U";
  };

  return (
    <div className={styles["profile-container"]}>
      {/* Header - matched to Settings structure for identical top spacing */}
      <div className={styles["header-section"]}>
        <h1 className={styles["header-title"]}>My Profile</h1>
      </div>

      <section className={styles["profile-section"]}>
        {/* Avatar + Intro */}
        <div className={styles["profile-header"]}>
          <div className={styles["avatar-container"]}>
            {avatarSrc ? (
              <img
                src={avatarSrc}
                alt="Profile"
                className={styles["avatar-img"]}
              />
            ) : (
              <div className={styles["avatar-placeholder"]}>
                {getInitials(formData.fullName)}
              </div>
            )}

            <button
              type="button"
              className={styles["avatar-edit-btn"]}
              onClick={handleAvatarClick}
              aria-label="Change Profile Picture"
            >
              <i className="fa-solid fa-camera"></i>
            </button>
            <input
              type="file"
              ref={fileInputRef}
              hidden
              accept="image/*"
              onChange={handleFileChange}
            />
          </div>

          <div className={styles["profile-intro"]}>
            <h2>{formData.fullName || "User"}</h2>
            <p className={styles["role-text"]}>
              {formData.role && formData.org
                ? `${formData.role} at ${formData.org}`
                : formData.role || formData.org || "No Role Defined"}
            </p>
          </div>
        </div>

        {/* Form */}
        <form className={styles["profile-form"]} onSubmit={handleSave}>
          <div className={styles["form-row"]}>
            <div className={styles["form-group"]}>
              <label htmlFor="fullName">Full Name</label>
              <input
                type="text"
                id="fullName"
                className={getInputClass(formData.fullName)}
                value={formData.fullName}
                onChange={handleChange}
                placeholder="Your Full Name"
                required
              />
            </div>
            <div className={styles["form-group"]}>
              <label htmlFor="email">Email Address</label>
              <input
                type="email"
                id="email"
                className={getInputClass(formData.email)}
                value={formData.email}
                onChange={handleChange}
                placeholder="name@company.com"
                required
              />
            </div>
          </div>

          <div className={styles["form-group"]}>
            <label htmlFor="bio">Bio</label>
            <textarea
              id="bio"
              className={getInputClass(formData.bio)}
              rows={4}
              value={formData.bio}
              onChange={handleChange}
              placeholder="Tell us a little about yourself..."
            />
          </div>

          <div className={styles["form-row"]}>
            <div className={styles["form-group"]}>
              <label htmlFor="role">Role</label>
              <input
                type="text"
                id="role"
                className={getInputClass(formData.role)}
                value={formData.role}
                onChange={handleChange}
                placeholder="e.g. Developer, Manager"
              />
            </div>
            <div className={styles["form-group"]}>
              <label htmlFor="org">Organization</label>
              <input
                type="text"
                id="org"
                className={getInputClass(formData.org)}
                value={formData.org}
                onChange={handleChange}
                placeholder="Company Name"
              />
            </div>
          </div>

          <div className={styles["form-actions"]}>
            <button
              type="button"
              className={`${styles["btn"]} ${styles["btn-secondary"]}`}
              onClick={handleCancel}
              disabled={!isDirty}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={`${styles["btn"]} ${styles["btn-primary"]}`}
              disabled={!isDirty}
            >
              {saveStatus}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}