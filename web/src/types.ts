export type JobType = "full_time" | "part_time" | "contract" | "internship";
export type ApplicationStatus =
  "applied" | "shortlisted" | "rejected" | "hired";
export interface User {
  id: number;
  username: string;
  role: "member" | "admin";
  is_active: boolean;
  email: string | null;
}
export interface Tokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  refresh_expires_in: number;
}
export interface Company {
  id: number;
  name: string;
  description: string | null;
  version: number;
}
export interface Job {
  id: number;
  version: number;
  title: string;
  company_id: number;
  company: string;
  location: string;
  description: string | null;
  salary_min: number | null;
  salary_max: number | null;
  remote: boolean;
  job_type: JobType | null;
}
export interface Application {
  id: number;
  job_id: number;
  applicant_id: number;
  cover_letter: string | null;
  status: ApplicationStatus;
  version: number;
  created_at: string;
  updated_at: string;
}
export interface ApplicationSummary extends Application {
  job_title: string;
  company: string;
  applicant_username: string;
  job_deleted: boolean;
}
export interface Notification {
  event_id: string;
  job_id: number;
  company_id: number;
  message: string;
  occurred_at: string;
  created_at: string;
  read_at: string | null;
}
