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
  social_x: string | null;
  social_facebook: string | null;
  social_instagram: string | null;
  social_youtube: string | null;
  contact_url: string | null;
  recruitment_url: string | null;
  source: string;
  source_url: string | null;
};

export type CompanyQuery = {
  q: string;
  region: string;
  industry: string;
  sort: "name" | "industry" | "region";
  view: "card" | "list";
  branch: number;
  searched: boolean;
  page: number;
  pageSize: number;
  all: boolean;
};

export type ProfileCounts = {
  /** Companies matching the text and "searched" filters, across all regions and industries. */
  total: number;
  /** Companies in a region (province, landsdeel, NL01 or "none") and industry ("" for all, or "none"). */
  count: (region: string, industry: string) => number;
};
