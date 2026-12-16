# Legacy Hardcoding Removal & Multi-Company Configuration Inventory

This document records every single-company (`MyTech Engineering`) hardcoded string, prefix, tax number, bank account, static letterhead, and person-specific email gate discovered during the SaaS transformation audit, and where each setting now lives in **FieldZenPro**.

## 1. Company Identity, Branding & Tax Defaults (`TenantSettings`)

| Legacy Hardcoded Value | Former Locations | New Multi-Company Source |
|---|---|---|
| `MY TECH ENGINEERING COMPANY (PVT) LTD.` | `InvoiceDocument`, `PurchaseOrderDocument`, `QuotationPdfService`, `SalesInvoicePdfService`, `SupplyQuotationPdfService`, `QuotationExcelService`, `SupplyQuotationExcelService` | `TenantSettings.LegalName` / `TenantSettings.DisplayName` |
| `7600035-3` / `5277714-4` / `8129759-4` / `0408990001131` | `SalesInvoice`, `SalesInvoiceDtos`, `SalesInvoiceForm.tsx`, PDF footers | `TenantSettings.NtnNumber` / `TenantSettings.StrnNumber` |
| Static `wwwroot/images/image2.png`, `image3.png`, `logo.png`, `stamp.png` | All QuestPDF services | Guarded by `TenantSettings.UseLegacyStaticLetterhead` (`true` only for Tenant 3); other companies use `LogoUrl` / `HeaderImageUrl` / `FooterImageUrl` / `StampUrl` or clean dynamic text headers |
| UBL & Meezan Bank IBANs | `SalesInvoicePdfService` | `TenantSettings.PrimaryBank*` & `SecondaryBank*` |
| Quetta / Karachi addresses, phones, `info@mytecheng.com`, `www.mytecheng.com` | PDF headers & footers | `TenantSettings.HeadOfficeAddress`, `Phone`, `SupportEmail`, `Website` |
| `Mr. Munawar Hasan`, `Engr. Muhammad Huzefa`, `Ahmed Faisal` | PDF signature blocks | `TenantSettings.Signatory*`, `EstimationSignatory*`, `InvoiceIssuer*` |
| `MTQ-`, `MTI-A`, `MTEC EN ` | `QuotationService`, `SupplyQuotationService`, `InvoiceService`, `EmployeeInfoService` | `TenantSettings.QuotationPrefix` (`QT`), `InvoicePrefix` (`INV-`), `EmployeePrefix` (`EMP`), `ArfPrefix` (`ARF`), `PoPrefix` (`PO`), `WorkOrderPrefix` (`JOB`) |
| `Letters/Communication By Mytech` | `SiteDocuments`, `ProjectDocumentsPage.tsx` | Normalized to `Letters/Communication` |

## 2. Role Capabilities & Workflow Routing (`Capabilities`, `TenantRolePermissions`, `UserPermissions`)

All `authorizedEmails.ts` (`usamamalikwork1..7@gmail.com`) and `@mytecheng.com` checks across 21 backend files and 17 frontend files were replaced by 9 tenant-configurable capability keys:

| Capability Key | Default Roles | Purpose |
|---|---|---|
| `ceo.override` | `CEO` | Final ARF / ApplicationForm / VehicleTravelForm approval, ARF Exceptions, post-submit Expense override |
| `director.approve` | `CEO`, `Project Director` | Stage-1 ARF / ApplicationForm / VehicleTravelForm approval |
| `accounts.access` | `CEO`, `Project Director`, `Accounts Head`, `Accounts Assistant` | Accounts ARF Dashboard, Expense Auditor, ARF Returns, Finance counters |
| `accounts.release_payment` | `CEO`, `Accounts Head` | Release ARF payments & Manage Cheques |
| `quotations.approve` | `CEO`, `Project Director` | Quotation approval queue & BOQ estimator assignment |
| `supply_quotations.access` | `CEO`, `Project Director`, `Procurement Head`, `Estimation` | Supply Quotations module |
| `products.manage` | `CEO`, `Project Director`, `Estimation`, `Procurement Head` | Product catalog & price-list import |
| `sales.team_view` | `CEO`, `Project Director`, `Regional Head` | Multi-salesman activity & visit oversight |
| `settings.manage` | `CEO`, `Project Director` | Company Settings (`/settings/company`) branding, prefixes, workflows & permissions matrix |

Tenant 3 (`MytechEngineering`) is seeded via EF Core migration SQL with its exact historical prefixes, branding, bank accounts, workflow notification emails (`TenantSettings.WorkflowRulesJson`), and per-user capability grants (`UserPermissions`) so existing production operations continue with zero behavioral disruption.

## 3. Commercial License Compliance

- Removed `EPPlus` (`NonCommercialPersonal` / `NonCommercialOrganization`) from `FieldZenPro.Infrastructure` and `Program.cs`.
- Ported all 5 Excel import/export services (`AssetImportService`, `ProductImportService`, `FikeProductImportService`, `QuotationExcelService`, `SupplyQuotationExcelService`) to MIT-licensed **ClosedXML (`0.104.2`)**.
