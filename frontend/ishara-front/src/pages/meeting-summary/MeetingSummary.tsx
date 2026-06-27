import { useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Download, FileText, AlertCircle, Loader2 } from 'lucide-react';
import { useSummaryPolling } from '../../hooks/useSummaryPolling';
import styles from './MeetingSummary.module.css';

export default function MeetingSummary() {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const { summary, isPolling, error } = useSummaryPolling(code ?? null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [downloading, setDownloading] = useState(false);

  const isArabic = summary?.language === 'AR';
  const dir = isArabic ? 'rtl' : 'ltr';

  const handleDownloadPdf = async () => {
    if (!contentRef.current) return;
    setDownloading(true);
    try {
      const [{ default: jsPDF }, { default: html2canvas }] = await Promise.all([
        import('jspdf'),
        import('html2canvas'),
      ]);
      const canvas = await html2canvas(contentRef.current, { scale: 2, backgroundColor: '#ffffff' });
      const imgData = canvas.toDataURL('image/png');
      const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const imgWidth = pageWidth;
      const imgHeight = (canvas.height * imgWidth) / canvas.width;

      let heightLeft = imgHeight;
      let position = 0;
      pdf.addImage(imgData, 'PNG', 0, position, imgWidth, imgHeight);
      heightLeft -= pageHeight;
      while (heightLeft > 0) {
        position -= pageHeight;
        pdf.addPage();
        pdf.addImage(imgData, 'PNG', 0, position, imgWidth, imgHeight);
        heightLeft -= pageHeight;
      }
      pdf.save(`meeting-summary-${code}.pdf`);
    } finally {
      setDownloading(false);
    }
  };

  const renderBody = () => {
    // Couldn't load (e.g. no summary exists for this meeting).
    if (error && !summary) {
      return (
        <div className={styles.stateCard}>
          <AlertCircle className={styles.stateIconMuted} size={40} />
          <h2>Summary unavailable</h2>
          <p>{error}</p>
        </div>
      );
    }

    if (summary?.status === 'FAILED') {
      return (
        <div className={styles.stateCard}>
          <AlertCircle className={styles.stateIconError} size={40} />
          <h2>Summary couldn’t be generated</h2>
          <p>{summary.errorMessage || 'Something went wrong while generating the summary.'}</p>
        </div>
      );
    }

    if (summary?.status === 'COMPLETED') {
      return (
        <>
          <div className={styles.actions}>
            <button className={styles.downloadBtn} onClick={handleDownloadPdf} disabled={downloading}>
              {downloading ? <Loader2 className={styles.spin} size={18} /> : <Download size={18} />}
              {downloading ? 'Preparing…' : 'Download PDF'}
            </button>
          </div>
          <div className={styles.paper} ref={contentRef} dir={dir}>
            <div className={styles.paperHeader}>
              <FileText size={20} />
              <span>Meeting Summary</span>
            </div>
            <div className={styles.summaryText}>{summary.summaryText}</div>
          </div>
        </>
      );
    }

    // QUEUED / PROCESSING / initial poll.
    return (
      <div className={styles.stateCard}>
        <Loader2 className={`${styles.stateIconMuted} ${styles.spin}`} size={40} />
        <h2>Generating summary…</h2>
        <p>This can take a few minutes. You can leave this page — we’ll email you when it’s ready.</p>
        {isPolling && <span className={styles.pollingNote}>Checking for updates…</span>}
      </div>
    );
  };

  return (
    <div className={styles.page}>
      <div className={styles.container}>
        <button className={styles.backBtn} onClick={() => navigate(-1)}>
          <ArrowLeft size={18} />
          Back
        </button>
        {renderBody()}
      </div>
    </div>
  );
}
