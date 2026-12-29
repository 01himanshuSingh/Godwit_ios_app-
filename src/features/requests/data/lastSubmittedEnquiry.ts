/** The enquiry just sent, so the shared success view can link a chat message to it. */
export type SubmittedEnquiry = {
  enquiryId: string;
  adminId: string;
  clientId: string;
  title: string;
  subtitle?: string;
};

let last: SubmittedEnquiry | null = null;

export function rememberSubmittedEnquiry(enquiry: SubmittedEnquiry): void {
  last = enquiry;
}

export function getSubmittedEnquiry(enquiryId: string): SubmittedEnquiry | null {
  return last?.enquiryId === enquiryId ? last : null;
}
