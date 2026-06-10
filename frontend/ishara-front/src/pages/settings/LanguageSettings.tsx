import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";
import { authService } from "../../services/auth.service";
import { userService } from "../../services/user.service";
import { useLanguages } from "../../contexts/LanguageContext";
import type { User } from "../../types/auth.types";
import styles from "./LanguageSettings.module.css";

export default function LanguageSettings() {
  const { signLanguages, captionLanguages, isLoading: languagesLoading } = useLanguages();
  const [user, setUser] = useState<User | null>(null);
  const [signLanguageCode, setSignLanguageCode] = useState("");
  const [captionLanguageCode, setCaptionLanguageCode] = useState("");
  const [isLoadingUser, setIsLoadingUser] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    const loadUser = async () => {
      try {
        const currentUser = await authService.getCurrentUser();
        if (!active) return;
        setUser(currentUser);
        setSignLanguageCode(currentUser.preferredSignLanguage?.code ?? "");
        setCaptionLanguageCode(currentUser.preferredCaptionLanguage?.code ?? "");
      } catch (loadError) {
        if (!active) return;
        console.error("Failed to load language preferences:", loadError);
        setError("Could not load your language preferences.");
      } finally {
        if (active) setIsLoadingUser(false);
      }
    };

    void loadUser();
    return () => {
      active = false;
    };
  }, []);

  const initialValues = useMemo(() => ({
    signLanguageCode: user?.preferredSignLanguage?.code ?? "",
    captionLanguageCode: user?.preferredCaptionLanguage?.code ?? "",
  }), [user]);

  const isDirty = (
    signLanguageCode !== initialValues.signLanguageCode ||
    captionLanguageCode !== initialValues.captionLanguageCode
  );
  const isBusy = languagesLoading || isLoadingUser || isSaving;

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setStatus("");
    setError("");
    setIsSaving(true);

    try {
      const updatedUser = await userService.updateLanguagePreferences({
        signLanguageCode: signLanguageCode || null,
        captionLanguageCode: captionLanguageCode || null,
      });
      setUser(updatedUser);
      setSignLanguageCode(updatedUser.preferredSignLanguage?.code ?? "");
      setCaptionLanguageCode(updatedUser.preferredCaptionLanguage?.code ?? "");
      setStatus("Language preferences saved.");
    } catch (saveError) {
      console.error("Failed to save language preferences:", saveError);
      setError((saveError as Error).message || "Could not save language preferences.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleCancel = () => {
    setSignLanguageCode(initialValues.signLanguageCode);
    setCaptionLanguageCode(initialValues.captionLanguageCode);
    setStatus("");
    setError("");
  };

  return (
    <div className={styles["language-settings"]}>
      <div className={styles["header-section"]}>
        <Link to="/home/settings" className={styles["back-link"]}>
          Back to settings
        </Link>
        <h1 className={styles["header-title"]}>In-Meeting Language</h1>
      </div>

      <form className={styles["settings-form"]} onSubmit={handleSave}>
        {error && <div className={styles["error-banner"]}>{error}</div>}
        {status && <div className={styles["success-banner"]}>{status}</div>}

        <div className={styles["form-group"]}>
          <label htmlFor="captionLanguageCode">Caption language</label>
          <select
            id="captionLanguageCode"
            value={captionLanguageCode}
            disabled={isBusy}
            onChange={(event) => setCaptionLanguageCode(event.target.value)}
          >
            <option value="">Not selected</option>
            {captionLanguages.map((language) => (
              <option key={language.code} value={language.code}>
                {language.name}
              </option>
            ))}
          </select>
        </div>

        <div className={styles["form-group"]}>
          <label htmlFor="signLanguageCode">Sign language</label>
          <select
            id="signLanguageCode"
            value={signLanguageCode}
            disabled={isBusy}
            onChange={(event) => setSignLanguageCode(event.target.value)}
          >
            <option value="">Not selected</option>
            {signLanguages.map((language) => (
              <option key={language.code} value={language.code}>
                {language.name}
              </option>
            ))}
          </select>
        </div>

        <div className={styles["form-actions"]}>
          <button
            type="button"
            className={`${styles.btn} ${styles["btn-secondary"]}`}
            onClick={handleCancel}
            disabled={!isDirty || isBusy}
          >
            Cancel
          </button>
          <button
            type="submit"
            className={`${styles.btn} ${styles["btn-primary"]}`}
            disabled={!isDirty || isBusy}
          >
            {isSaving ? "Saving..." : "Save changes"}
          </button>
        </div>
      </form>
    </div>
  );
}
