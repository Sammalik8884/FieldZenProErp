# FzpERP Mobile Application (Google Play Store & iOS — Expo React Native)

Built with the exact FieldZenPro High-Contrast Light Theme (`#FFFFFF` / `#F8FAFC` / `#1E3A8A` / `#F97316`), connected to `https://mytecherp-backend-prod-900.azurewebsites.net/api`.

## Key Modules
1. Instant Live ERP Trial + Multi-Tenant Sign-In + New Company Workspace Registration.
2. 1-Screen Executive Cockpit: Quote pipeline, pending ARF funds, open receivables, warehouse SKUs, and field work orders.
3. ARF & Expense Governance: Review and release Amount Request Forms or submit new project fund requests.
4. Commercial Sales & Billing: Approve BOQ quotations, create new quotes, record invoice payments (ACH Bank, Card, Cheque, Wire), and share summaries.
5. Multi-Warehouse Stock & Procurement: Track warehouse inventory, low-stock alerts, and issue Purchase Requisitions / POs.
6. Field Work Orders & Zen AI Copilot: Start/complete field engineering jobs and query live ERP records in plain English.
7. Google Play Store Ready: `com.fzperp.mobile`, 1024x1024 icons, adaptive icon, splash screen, Android App Bundle (`app-bundle` `.aab`), zero unnecessary Android permissions, and zero user-facing asterisks.

## Build & Verify
```bash
cd mobile
npm install
npm run typecheck
npx expo export --platform android
```

## Google Play Store Build (.AAB)
```bash
eas build --platform android --profile production
```
