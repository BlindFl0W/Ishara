import React, { useState, useRef, useEffect } from "react";
import Cropper from "react-easy-crop";
import styles from "./Profile.module.css";
import { authService } from "../../services/auth.service";
import { userService } from "../../services/user.service";
import type { UserProfileResponse, UserUpdateRequest } from "../../types/user.types";
import getCroppedImg from "../../utils/cropImage";

interface FormState extends UserUpdateRequest {
  email: string;
}

export default function Profile() {
  const [savedData, setSavedData] = useState<UserProfileResponse | null>(null);
  const [formData, setFormData] = useState<FormState>({
    name: "",
    email: "",
    bio: "",
    role: "",
    organization: "",
  });

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [avatarSrc, setAvatarSrc] = useState<string | null>(null);
  const [isAvatarDirty, setIsAvatarDirty] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [saveStatus, setSaveStatus] = useState("Save Changes");

  // Cropper State
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<any>(null);
  const [isCropModalOpen, setIsCropModalOpen] = useState(false);
  const [imageToCrop, setImageToCrop] = useState<string | null>(null);
  const [croppedAvatarBlob, setCroppedAvatarBlob] = useState<Blob | null>(null);

  // --- 1. Fetch Real User Profile ---
  useEffect(() => {
    const fetchUserData = async () => {
      try {
        const profile = await userService.getUserProfile();

        setSavedData(profile);
        setFormData({
          name: profile.name || "",
          email: profile.email || "",
          bio: profile.bio || "",
          role: profile.role || "",
          organization: profile.organization || ""
        });

        if (profile.avatarUrl) {
          setAvatarSrc(profile.avatarUrl);
        }
      } catch (error) {
        console.error("Failed to load profile:", error);
      } finally {
        setIsLoading(false);
      }
    };

    fetchUserData();
  }, []);

  const isDataDirty =
    formData.name !== (savedData?.name || "") ||
    formData.bio !== (savedData?.bio || "") ||
    formData.role !== (savedData?.role || "") ||
    formData.organization !== (savedData?.organization || "");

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

      // Match backend limit of 10MB
      if (file.size > 10 * 1024 * 1024) {
        alert("File is too large! Please select an image under 10MB.");
        return;
      }

      const reader = new FileReader();
      reader.onload = (ev) => {
        if (ev.target?.result) {
          setImageToCrop(ev.target.result as string);
          setIsCropModalOpen(true);
          // Reset file input so the same file can be selected again
          if (fileInputRef.current) {
            fileInputRef.current.value = "";
          }
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const onCropComplete = (_croppedArea: any, croppedAreaPixels: any) => {
    setCroppedAreaPixels(croppedAreaPixels);
  };

  const handleApplyCrop = async () => {
    if (!imageToCrop || !croppedAreaPixels) return;

    try {
      const croppedBlob = await getCroppedImg(imageToCrop, croppedAreaPixels);
      if (croppedBlob) {
        setCroppedAvatarBlob(croppedBlob);
        setAvatarSrc(URL.createObjectURL(croppedBlob));
        setIsAvatarDirty(true);
        setIsCropModalOpen(false);
        setImageToCrop(null);
      }
    } catch (e) {
      console.error("Failed to crop image:", e);
      alert("Failed to crop image. Please try again.");
    }
  };

  const handleCancelCrop = () => {
    setIsCropModalOpen(false);
    setImageToCrop(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!savedData) return;

    setIsSaving(true);
    setSaveStatus("Saving...");

    try {
      const promises: Promise<unknown>[] = [];
      let updatedProfile = savedData;

      // 1. Save Text Data if changed
      if (isDataDirty) {
        const changedData: Partial<UserUpdateRequest> = {};
        if (formData.name !== savedData.name) changedData.name = formData.name;
        if (formData.bio !== savedData.bio) changedData.bio = formData.bio;
        if (formData.role !== savedData.role) changedData.role = formData.role;
        if (formData.organization !== savedData.organization) changedData.organization = formData.organization;

        const updateRequest: UserUpdateRequest = {
          name: changedData.name,
          bio: changedData.bio,
          role: changedData.role,
          organization: changedData.organization
        };

        promises.push(userService.updateProfile(updateRequest));
      }

      // 2. Save Avatar if changed
      if (isAvatarDirty && croppedAvatarBlob) {
        // Convert Blob to File
        const file = new File([croppedAvatarBlob], "avatar.jpg", { type: "image/jpeg" });
        promises.push(userService.uploadAvatar(file));
      }

      // Wait for all saves to complete
      if (promises.length > 0) {
        await Promise.all(promises);

        // Refresh local storage if name changed
        if (formData.name !== savedData.name) {
          try {
            const cachedUser = await authService.getCurrentUser();
            cachedUser.name = formData.name || "";
            localStorage.setItem("user", JSON.stringify(cachedUser));
            // Dispatch a custom event to notify components like Dashboard Header
            window.dispatchEvent(new Event("storage"));
          } catch (e) {
            console.error("Failed to update cached user data:", e);
          }
        }

        // Re-fetch the fully updated profile to sync state
        updatedProfile = await userService.getUserProfile();
        setSavedData(updatedProfile);
      }

      setIsAvatarDirty(false);
      setSaveStatus("Saved!");
      setTimeout(() => setSaveStatus("Save Changes"), 2000);
    } catch (error) {
      console.error("Failed to save profile:", error);
      setSaveStatus("Error Saving");
      setTimeout(() => setSaveStatus("Save Changes"), 2000);
    } finally {
      setIsSaving(false);
    }
  };

  const handleCancel = () => {
    if (!savedData) return;
    setFormData({
      name: savedData.name || "",
      email: savedData.email || "",
      bio: savedData.bio || "",
      role: savedData.role || "",
      organization: savedData.organization || ""
    });
    setAvatarSrc(savedData.avatarUrl || null);
    setIsAvatarDirty(false);
    setCroppedAvatarBlob(null);
  };

  const getInputClass = (val: string) => {
    return val && val.trim() !== "" ? styles["filled"] : "";
  };

  const getInitials = (name: string) => {
    return name && name.trim().length > 0 ? name.charAt(0).toUpperCase() : "U";
  };

  if (isLoading) {
    return <div style={{ padding: "40px", color: "#fafafa" }}>Loading profile...</div>;
  }

  return (
    <div className={styles["profile-container"]}>
      <div className={styles["header-section"]}>
        <h1 className={styles["header-title"]}>My Profile</h1>
      </div>

      <section className={styles["profile-section"]}>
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
                {getInitials(formData.name || "")}
              </div>
            )}

            <button
              type="button"
              className={styles["avatar-edit-btn"]}
              onClick={handleAvatarClick}
              aria-label="Change Profile Picture"
              disabled={isSaving}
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
            <h2>{formData.name || "User"}</h2>
            <p className={styles["role-text"]}>
              {formData.role && formData.organization
                ? `${formData.role} at ${formData.organization}`
                : formData.role || formData.organization || "No Role Defined"}
            </p>
          </div>
        </div>

        <form className={styles["profile-form"]} onSubmit={handleSave}>
          <div className={styles["form-row"]}>
            <div className={styles["form-group"]}>
              <label htmlFor="name">Full Name</label>
              <input
                type="text"
                id="name"
                className={getInputClass(formData.name || "")}
                value={formData.name}
                onChange={handleChange}
                placeholder="Your Name"
                required
                disabled={isSaving}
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
                placeholder="name@example.com"
                required
                readOnly
                style={{ opacity: 0.7, cursor: "not-allowed" }}
                disabled={isSaving}
              />
            </div>
          </div>

          <div className={styles["form-group"]}>
            <label htmlFor="bio">Bio</label>
            <textarea
              id="bio"
              className={getInputClass(formData.bio || "")}
              rows={4}
              value={formData.bio}
              onChange={handleChange}
              placeholder="Tell us a little about yourself..."
              disabled={isSaving}
            />
          </div>

          <div className={styles["form-row"]}>
            <div className={styles["form-group"]}>
              <label htmlFor="role">Role</label>
              <input
                type="text"
                id="role"
                className={getInputClass(formData.role || "")}
                value={formData.role}
                onChange={handleChange}
                placeholder="e.g. Developer, Manager"
                disabled={isSaving}
              />
            </div>
            <div className={styles["form-group"]}>
              <label htmlFor="organization">Organization</label>
              <input
                type="text"
                id="organization"
                className={getInputClass(formData.organization || "")}
                value={formData.organization}
                onChange={handleChange}
                placeholder="Company Name"
                disabled={isSaving}
              />
            </div>
          </div>

          <div className={styles["form-actions"]}>
            <button
              type="button"
              className={`${styles["btn"]} ${styles["btn-secondary"]}`}
              onClick={handleCancel}
              disabled={!isDirty || isSaving}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={`${styles["btn"]} ${styles["btn-primary"]}`}
              disabled={!isDirty || isSaving}
            >
              {isSaving ? (
                <><i className="fa-solid fa-spinner fa-spin" style={{ marginRight: '8px' }}></i> Saving...</>
              ) : (
                saveStatus
              )}
            </button>
          </div>
        </form>
      </section>

      {/* Cropper Modal */}
      {isCropModalOpen && imageToCrop && (
        <div className={styles["crop-modal-overlay"]}>
          <div className={styles["crop-modal-content"]}>
            <div className={styles["crop-container"]}>
              <Cropper
                image={imageToCrop}
                crop={crop}
                zoom={zoom}
                aspect={1}
                cropShape="round"
                showGrid={false}
                onCropChange={setCrop}
                onCropComplete={onCropComplete}
                onZoomChange={setZoom}
              />
            </div>
            <div className={styles["crop-controls"]}>
              <input
                type="range"
                value={zoom}
                min={1}
                max={3}
                step={0.1}
                aria-labelledby="Zoom"
                onChange={(e) => setZoom(Number(e.target.value))}
                className={styles["zoom-slider"]}
              />
            </div>
            <div className={styles["crop-actions"]}>
              <button type="button" onClick={handleCancelCrop} className={`${styles["btn"]} ${styles["btn-secondary"]}`}>
                Cancel
              </button>
              <button type="button" onClick={handleApplyCrop} className={`${styles["btn"]} ${styles["btn-primary"]}`}>
                Apply Crop
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}