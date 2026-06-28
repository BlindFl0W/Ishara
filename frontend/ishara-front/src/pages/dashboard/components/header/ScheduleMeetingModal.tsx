import { useState, useEffect } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useGoogleLogin } from '@react-oauth/google';
import { meetingService } from '../../../../services/meeting.service';
import { googleCalendarService } from '../../../../services/googleCalendar.service';
import DatePicker from 'react-datepicker';
import 'react-datepicker/dist/react-datepicker.css';
import styles from './ScheduleMeetingModal.module.css';

// ─── Schema ──────────────────────────────────────────────────────────────────

const schema = z
  .object({
    title: z.string().max(255).optional(),
    description: z.string().max(2000).optional(),
    start: z.date({ message: 'Start time is required' }),
    end: z.date().optional().nullable(),
    addToGoogleCalendar: z.boolean(),
    attendees: z.string().optional(),
  })
  .refine(v => !v.end || v.end > v.start, {
    message: 'End time must be after start time',
    path: ['end'],
  });

type FormValues = z.infer<typeof schema>;

// ─── Component ───────────────────────────────────────────────────────────────

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onCreated?: () => void;
}

export default function ScheduleMeetingModal({ isOpen, onClose, onCreated }: Props) {
  const [calendarConnected, setCalendarConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);

  const {
    register,
    control,
    handleSubmit,
    watch,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { addToGoogleCalendar: true, start: new Date() },
  });

  const wantsCalendar = watch('addToGoogleCalendar');

  useEffect(() => {
    if (isOpen) {
      setIsSuccess(false);
      reset();
      googleCalendarService.getStatus().then(setCalendarConnected).catch(() => {});
    }
  }, [isOpen, reset]);

  const connectCalendar = useGoogleLogin({
    flow: 'auth-code',
    scope: 'https://www.googleapis.com/auth/calendar.events',
    onSuccess: async ({ code }) => {
      try {
        await googleCalendarService.connect(code);
        setCalendarConnected(true);
        setError(null);
      } catch (e: unknown) {
        const msg =
          (e as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          'Could not connect Google Calendar';
        setError(msg);
      }
    },
    onError: () => setError('Google Calendar authorization failed'),
  });

  const parseEmails = (raw: string | undefined) =>
    (raw ?? '').split(/[\s,;]+/).map(s => s.trim()).filter(Boolean);

  const onSubmit = async (v: FormValues) => {
    setError(null);
    const attendeeEmails = parseEmails(v.attendees);
    try {
      await meetingService.createScheduledMeeting({
        title: v.title?.trim() || undefined,
        description: v.description?.trim() || undefined,
        scheduledStartTime: v.start.toISOString(),
        scheduledEndTime: v.end ? v.end.toISOString() : undefined,
        addToGoogleCalendar: v.addToGoogleCalendar && calendarConnected,
        attendeeEmails,
      });
      setIsSuccess(true);
      onCreated?.();
    } catch (e: unknown) {
      const msg =
        (e as { response?: { data?: { message?: string } } })?.response?.data?.message ??
        (e instanceof Error ? e.message : 'Failed to schedule meeting');
      setError(msg);
    }
  };

  if (!isOpen) return null;

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.modal} onClick={e => e.stopPropagation()}>

        {/* ── Header ── */}
        <div className={styles.header}>
          <div className={styles.headerLeft}>
            <div className={styles.headerIcon}>
              <i className="fa-solid fa-calendar-days" />
            </div>
            <div>
              <h2 className={styles.title}>Schedule a Meeting</h2>
              <p className={styles.subtitle}>Set a time and invite attendees</p>
            </div>
          </div>
          <button className={styles.closeBtn} onClick={onClose} type="button" aria-label="Close">
            <i className="fa-solid fa-xmark" />
          </button>
        </div>

        {/* ── Error banner ── */}
        {error && !isSuccess && (
          <div className={styles.errorBanner}>
            <i className="fa-solid fa-circle-exclamation" style={{ marginTop: '0.05rem', flexShrink: 0 }} />
            {error}
          </div>
        )}

        {isSuccess ? (
          <div className={styles.successView}>
            <div className={styles.successIcon}>
              <i className="fa-solid fa-check-circle" />
            </div>
            <h3 className={styles.successTitle}>Meeting Scheduled!</h3>
            <p className={styles.successDesc}>
              Your meeting has been successfully created.
              {wantsCalendar && calendarConnected && (
                <><br/>Calendar invites have been sent to all attendees.</>
              )}
            </p>
            <button className={styles.submitBtn} onClick={onClose} style={{ width: '100%', justifyContent: 'center' }}>
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)}>

            {/* ── Title ── */}
            <div className={styles.field}>
              <label className={styles.label}>
                Title <span className={styles.optional}>(optional)</span>
              </label>
              <input
                className={styles.input}
                type="text"
                {...register('title')}
                placeholder="e.g. Team Standup"
                autoFocus
              />
            </div>

            {/* ── Description ── */}
            <div className={styles.field}>
              <label className={styles.label}>
                Description <span className={styles.optional}>(optional)</span>
              </label>
              <input
                className={styles.input}
                type="text"
                {...register('description')}
                placeholder="What is this meeting about?"
              />
            </div>

            {/* ── Start Datetime ── */}
            <div className={styles.field}>
              <label className={styles.label}>Start</label>
              <div className={styles.datetimeWrapper}>
                <i className={`fa-regular fa-clock ${styles.datetimeIcon}`} />
                <Controller
                  name="start"
                  control={control}
                  render={({ field }) => (
                    <DatePicker
                      selected={field.value}
                      onChange={field.onChange}
                      showTimeSelect
                      dateFormat="MMM d, yyyy h:mm aa"
                      className={styles.datetimeInput}
                    />
                  )}
                />
              </div>
              {errors.start && <span className={styles.fieldError}>{errors.start.message}</span>}
            </div>

            {/* ── End Datetime ── */}
            <div className={styles.field}>
              <label className={styles.label}>
                End <span className={styles.optional}>(optional)</span>
              </label>
              <div className={styles.datetimeWrapper}>
                <i className={`fa-regular fa-clock ${styles.datetimeIcon}`} />
                <Controller
                  name="end"
                  control={control}
                  render={({ field }) => (
                    <DatePicker
                      selected={field.value}
                      onChange={field.onChange}
                      showTimeSelect
                      dateFormat="MMM d, yyyy h:mm aa"
                      placeholderText="Select end time"
                      className={styles.datetimeInput}
                      isClearable
                    />
                  )}
                />
              </div>
              {errors.end && <span className={styles.fieldError}>{errors.end.message}</span>}
            </div>

            {/* ── Attendees — always visible ── */}
            <div className={styles.field}>
              <label className={styles.label}>
                Invite attendees <span className={styles.optional}>(optional)</span>
              </label>
              <input
                className={styles.input}
                type="text"
                {...register('attendees')}
                placeholder="alice@example.com, bob@example.com"
              />
              <span className={styles.attendeesHint}>
                <i className="fa-solid fa-envelope" style={{ marginRight: '0.35rem', color: '#6366f1' }} />
                Each address will receive an email invitation with the meeting link.
              </span>
            </div>

            <div className={styles.divider} />

            {/* ── Google Calendar toggle card ── */}
            <div className={styles.calendarSection}>
              <div className={styles.toggleRow}>
                <div className={styles.toggleLabel}>
                  <div className={styles.toggleLabelIcon}>
                    <i className="fa-brands fa-google" />
                  </div>
                  <div>
                    <div className={styles.toggleLabelText}>Add to Google Calendar</div>
                    <div className={styles.toggleLabelSub}>
                      Creates an event and sends calendar invites
                    </div>
                  </div>
                </div>

                {/* Toggle switch */}
                <label className={styles.switch}>
                  <input
                    className={styles.switchInput}
                    type="checkbox"
                    {...register('addToGoogleCalendar')}
                  />
                  <span className={styles.switchTrack} />
                </label>
              </div>

              {/* Expanded area when toggle is on */}
              {wantsCalendar && (
                <div className={styles.calendarDetails}>
                  {calendarConnected ? (
                    <div className={styles.connectedBadge}>
                      <i className="fa-solid fa-circle-check" />
                      Google Calendar connected — attendees will also get a calendar invite
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        className={styles.connectGoogleBtn}
                        onClick={() => connectCalendar()}
                      >
                        <i className="fa-brands fa-google" />
                        Connect Google Calendar
                      </button>
                      <p className={styles.connectHint}>
                        A consent popup will ask for calendar access once.
                      </p>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* ── Actions ── */}
            <div className={styles.actions}>
              <button type="button" className={styles.cancelBtn} onClick={onClose}>
                Cancel
              </button>
              <button
                type="submit"
                className={styles.submitBtn}
                disabled={isSubmitting || (wantsCalendar && !calendarConnected)}
              >
                {isSubmitting
                  ? <><i className="fa-solid fa-spinner fa-spin" /> Scheduling…</>
                  : <><i className="fa-solid fa-calendar-plus" /> Schedule</>
                }
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
