import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { userService } from "../../services/user.service";
import styles from "./AccountSettings.module.css";

const passwordSchema = z.string()
  .min(8, "Password must be at least 8 characters")
  .regex(
    /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[\W_]).+$/,
    "Password must include uppercase, lowercase, number, and special character"
  );

const accountSettingsSchema = z.object({
  currentPassword: z.string().optional(),
  newPassword: passwordSchema,
  confirmPassword: z.string()
}).refine((data) => data.newPassword === data.confirmPassword, {
  message: "Passwords do not match",
  path: ["confirmPassword"],
});

type AccountSettingsFormValues = z.infer<typeof accountSettingsSchema>;

export default function AccountSettings() {
  const [hasPassword, setHasPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [apiError, setApiError] = useState("");

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<AccountSettingsFormValues>({
    resolver: zodResolver(accountSettingsSchema),
    defaultValues: {
      currentPassword: "",
      newPassword: "",
      confirmPassword: "",
    },
  });

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const profile = await userService.getUserProfile();
        if (!active) return;
        setHasPassword(profile.hasPassword);
      } catch (e) {
        if (active) setApiError("Could not load your account.");
      } finally {
        if (active) setIsLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const onSubmit = async (data: AccountSettingsFormValues) => {
    setStatus("");
    setApiError("");
    setIsSaving(true);

    try {
      await userService.changePassword({
        currentPassword: hasPassword ? data.currentPassword : undefined,
        newPassword: data.newPassword,
      });
      setHasPassword(true);
      reset({ currentPassword: "", newPassword: "", confirmPassword: "" });
      setStatus(hasPassword ? "Password changed." : "Password set. You can now log in with email and password.");
    } catch (e) {
      setApiError((e as Error).message || "Could not update your password.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className={styles["language-settings"]}>
      <div className={styles["header-section"]}>
        <Link to="/home/settings" className={styles["back-link"]}>Back to settings</Link>
        <h1 className={styles["header-title"]}>{hasPassword ? "Change Password" : "Set a Password"}</h1>
      </div>

      <form className={styles["settings-form"]} onSubmit={handleSubmit(onSubmit)}>
        {apiError && <div className={styles["error-banner"]}>{apiError}</div>}
        {status && <div className={styles["success-banner"]}>{status}</div>}

        {hasPassword && (
          <div className={styles["form-group"]}>
            <label htmlFor="currentPassword">Current password</label>
            <input 
              id="currentPassword" 
              type="password" 
              disabled={isLoading || isSaving}
              {...register("currentPassword")}
            />
            {errors.currentPassword && <span className={styles["error-text"]}>{errors.currentPassword.message}</span>}
          </div>
        )}

        <div className={styles["form-group"]}>
          <label htmlFor="newPassword">New password</label>
          <input 
            id="newPassword" 
            type="password" 
            disabled={isLoading || isSaving}
            {...register("newPassword")}
          />
          {errors.newPassword && <span className={styles["error-text"]}>{errors.newPassword.message}</span>}
        </div>

        <div className={styles["form-group"]}>
          <label htmlFor="confirmPassword">Confirm new password</label>
          <input 
            id="confirmPassword" 
            type="password" 
            disabled={isLoading || isSaving}
            {...register("confirmPassword")}
          />
          {errors.confirmPassword && <span className={styles["error-text"]}>{errors.confirmPassword.message}</span>}
        </div>

        <div className={styles["form-actions"]}>
          <button type="submit" className={`${styles.btn} ${styles["btn-primary"]}`}
            disabled={isLoading || isSaving}>
            {isSaving ? "Saving..." : (hasPassword ? "Change password" : "Set password")}
          </button>
        </div>
      </form>
    </div>
  );
}
