export type Industry = {
  cbs_key: string;
  title: string;
  description: string | null;
  sbi_code: string | null;
  section_letter: string | null;
  level: string;
  company_count: number | null;
  natural_persons: number | null;
  legal_persons: number | null;
  period: string | null;
  period_label: string | null;
  period_status: string | null;
  sort_key: string;
};

export type Region = {
  cbs_key: string;
  name: string;
  level: string;
  establishment_count: number | null;
  period: string | null;
  period_label: string | null;
  period_status: string | null;
  sort_key: string;
};

export type RegionIndustry = {
  region_key: string;
  industry_key: string;
  establishment_count: number | null;
  period: string | null;
};

export type Company = {
  id: string;
  external_id: string;
  name: string;
  logo_url: string | null;
  website_url: string | null;
  email: string | null;
  phone: string | null;
  street_address: string | null;
  postcode: string | null;
  city: string | null;
  region_key: string | null;
  region_name: string | null;
  industry_key: string | null;
  industry_title: string | null;
  industry_label: string | null;
  social_linkedin: string | null;
  social_youtube: string | null;
  contact_url: string | null;
  /** Careers page on the company site. */
  recruitment_url: string | null;
  contact_form: ContactFormStatus | null;
  category: string | null;
  /** Themed sector above the category (scripts/sectors.mjs). */
  sector: string | null;
  /** Main image of the company website, once it has been looked up. */
  hero_image_url: string | null;
  /** The website the company is reached through (scripts/add-site-key.sql). One message per site. */
  site_key: string | null;
  site_description: string | null;
  region_inferred: boolean;
  industry_inferred: boolean;
  source: string;
  source_url: string | null;
};

/** Result of checking a company's contact page (scripts/find-pages.mjs). */
export type ContactFormStatus = "form" | "captcha" | "none" | "no_page" | "unreachable";

/** A group of companies with a contact page, by the result of the website check ("unchecked": not checked yet). */
export type ContactGroup = ContactFormStatus | "unchecked";

/** Directory filter on how a company can be reached. */
export type Reach = "" | "checked" | "contact" | "form" | "careers" | "new";

export type CompanyQuery = {
  q: string;
  region: string;
  industry: string;
  category: string;
  sector: string;
  city: string;
  reach: Reach;
  /** Only companies that have not received a message yet. */
  unsent: boolean;
  /** Only companies whose contact form can be sent automatically. */
  canSend: boolean;
  /** Only companies with a known contact page. */
  hasContact: boolean;
  /** With a contact page shown: only these contact form groups. Empty for every group. */
  forms: ContactGroup[];
  /** Only companies with a known careers / job postings page. */
  hasCareers: boolean;
  sort: "name" | "industry" | "region" | "city";
  view: "card" | "list";
  page: number;
  pageSize: number;
  all: boolean;
};

export type ProfileCounts = {
  /** Companies matching the other filters, across all regions and industries. */
  total: number;
  /** Companies in a region (province, landsdeel, NL01 or "none") and industry ("" for all, or "none"). */
  count: (region: string, industry: string) => number;
};
