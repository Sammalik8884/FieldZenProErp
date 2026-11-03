export const USAMA_WORK_EMAILS = [
    "usamamalikwork1@gmail.com",
    "usamamalikwork2@gmail.com",
    "usamamalikwork3@gmail.com",
    "usamamalikwork4@gmail.com",
    "usamamalikwork5@gmail.com",
    "usamamalikwork6@gmail.com",
    "usamamalikwork7@gmail.com",
];

export const isAuthorizedWorkEmail = (email?: string | null): boolean => {
    if (!email) return false;
    const lower = email.toLowerCase().trim();
    return USAMA_WORK_EMAILS.includes(lower);
};
