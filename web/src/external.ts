export const externalStatuses = {
  saved: "Saved",
  applied: "Applied",
  assessment: "Assessment",
  interview: "Interview",
  offer: "Offer",
  rejected: "Not selected",
  withdrawn: "Withdrawn",
};

export interface ExternalApplication {
  id: number;
  version: number;
  company: string;
  role: string;
  location: string | null;
  job_url: string;
  source: "browser_capture" | "manual";
  submission_detected: boolean;
  status: keyof typeof externalStatuses;
  applied_on: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  last_email_at?: string | null;
}
