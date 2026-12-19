import { useState, useEffect } from "react";
import { useNavigate, useParams, Link } from "react-router-dom";
import { employeeInfoService } from "../../services/hr/employeeInfoService";
import { CreateEmployeeInfo } from "../../types/hr/employeeInfo";
import { toast } from "react-hot-toast";
import { ArrowLeft, UserCheck, UserPlus, Save, List } from "lucide-react";
import { useAuth } from "../../auth/AuthContext";

export default function EmployeeInfoFormPage() {
    const { id } = useParams();
    const navigate = useNavigate();
    const { hasRole, countryProfile, countryCode } = useAuth();
    const isEditing = !!id;

    const [isLoading, setIsLoading] = useState(isEditing);
    const [isSaving, setIsSaving] = useState(false);
    const isSiteSupervisorOnly = hasRole(["Site Supervisor"]) && !hasRole(["CEO", "Project Director", "Accounts Head"]);
    
    const [attachments, setAttachments] = useState<File[]>([]);

    // Form State
    const [formData, setFormData] = useState<CreateEmployeeInfo>({
        employmentType: "",
        isActive: true,
        employeeNumber: "", employeeName: "", mailingAddress: "", mothersMaidenName: "",
        grossSalary: "", designation: "", accountBranchCode: "", officePhoneNo: "",
        mobileNetwork: "", mobileNumber: "", placeOfBirth: "", emailAddress: "",
        employeeCnicNumber: "", fatherHusbandName: "", gender: "", dateOfBirth: "",
        dateOfIssue: "", expiryDate: "", presentAddress: "", paDistrictCity: "",
        permanentAddress: "", kinFullName: "", kinCnicNumber: "", kinRelationship: "",
        kinMobileNumber: ""
    });

    useEffect(() => {
        if (isEditing && id) {
            employeeInfoService.getById(Number(id)).then(data => {
                setFormData(data as unknown as CreateEmployeeInfo);
                setIsLoading(false);
            }).catch(() => {
                toast.error("Failed to load employee data");
                navigate("/hr/employees");
            });
        }
    }, [id, isEditing, navigate]);

    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
    };

    const handleSave = async () => {
        setIsSaving(true);
        try {
            let savedId = id ? Number(id) : 0;
            if (isEditing && id) {
                await employeeInfoService.update(Number(id), formData);
                toast.success("Employee record updated!");
            } else {
                const res = await employeeInfoService.create(formData);
                savedId = res.id;
                toast.success("Employee record created!");
            }

            if (attachments.length > 0 && savedId) {
                toast.loading("Uploading attachments...", { id: "upload" });
                await employeeInfoService.uploadAttachments(savedId, attachments);
                toast.success("Attachments uploaded!", { id: "upload" });
            }

            if (isSiteSupervisorOnly) {
                navigate("/dashboard");
            } else {
                navigate("/hr/employees");
            }
        } catch (error) {
            toast.error("Failed to save record.");
        } finally {
            setIsSaving(false);
        }
    };

    if (isLoading) return <div className="p-10 text-center">Loading...</div>;

    // Step 1: Ask for Employment Type if not selected
    if (!formData.employmentType) {
        return (
            <div className="p-6 max-w-4xl mx-auto min-h-[70vh] flex flex-col items-center justify-center">
                <div className="text-center mb-8">
                    <h1 className="text-3xl font-bold tracking-tight mb-3">Employee Information Form</h1>
                    <p className="text-muted-foreground text-lg">Please select the employment type to proceed with data collection.</p>
                </div>
                
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 w-full max-w-2xl">
                    <button 
                        onClick={() => setFormData({ ...formData, employmentType: "Temporary Employee" })}
                        className="flex flex-col items-center justify-center p-10 bg-card border border-border rounded-lg hover:border-[#101828] transition-all group"
                    >
                        <div className="h-14 w-14 bg-[#f5f5f5] border border-border text-foreground rounded-lg flex items-center justify-center mb-4">
                            <UserCheck size={28} />
                        </div>
                        <h2 className="text-xl font-semibold text-foreground">Temporary Employee</h2>
                        <p className="text-sm text-muted-foreground mt-2 text-center">For contract or temporary staff</p>
                    </button>

                    <button 
                        onClick={() => setFormData({ ...formData, employmentType: "Permanent Employee" })}
                        className="flex flex-col items-center justify-center p-10 bg-card border border-border rounded-lg hover:border-[#e42b0c] transition-all group"
                    >
                        <div className="h-14 w-14 bg-[#1f1f1f] text-white rounded-lg flex items-center justify-center mb-4">
                            <UserPlus size={28} />
                        </div>
                        <h2 className="text-xl font-semibold text-foreground">Permanent Employee</h2>
                        <p className="text-sm text-muted-foreground mt-2 text-center">For full-time regular staff</p>
                    </button>
                </div>

                {!isSiteSupervisorOnly && (
                    <div className="mt-12 text-center">
                        <Link to="/hr/employees" className="text-primary hover:underline flex items-center justify-center gap-2">
                            <List size={16} /> View Employee Details / Directory
                        </Link>
                    </div>
                )}
            </div>
        );
    }

    // Input renderer helper
    const renderInput = (label: string, name: keyof CreateEmployeeInfo, type = "text", options?: string[]) => (
        <div className="space-y-1">
            <label className="text-xs font-semibold text-muted-foreground">{label}</label>
            {options ? (
                <select 
                    name={name} value={(formData[name] as string) || ""} onChange={handleInputChange}
                    className="w-full bg-background border border-input rounded-lg px-3 py-2 text-sm focus:border-[#101828] focus:outline-none"
                >
                    <option value="">-- Select --</option>
                    {options.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                </select>
            ) : (
                <input 
                    type={type} name={name} value={(formData[name] as string) || ""} onChange={handleInputChange}
                    className="w-full bg-background border border-input rounded-lg px-3 py-2 text-sm focus:border-[#101828] focus:outline-none"
                />
            )}
        </div>
    );

    return (
        <div className="p-6 max-w-5xl mx-auto pb-20">
            <div className="flex items-center gap-4 mb-6">
                <button className="p-2 border border-border rounded-lg hover:bg-muted" onClick={() => {
                    if (isEditing) navigate("/hr/employees");
                    else setFormData({ ...formData, employmentType: "" }); // Go back to selection
                }}>
                    <ArrowLeft className="h-4 w-4" />
                </button>
                <div>
                    <h1 className="text-2xl font-semibold tracking-tight text-foreground">{isEditing ? "Edit" : "New"} Employee Info</h1>
                    <p className="text-muted-foreground">
                        <span className="px-2.5 py-0.5 rounded-lg border border-border bg-muted text-foreground text-xs font-medium mr-2">
                            {formData.employmentType}
                        </span>
                        Please fill in the details below.
                    </p>
                </div>
                <div className="ml-auto">
                    <button onClick={handleSave} disabled={isSaving} className="flex items-center gap-2 px-4 py-2 bg-[#e42b0c] text-white rounded-lg text-sm font-medium hover:opacity-90 disabled:opacity-50">
                        <Save size={16} /> {isSaving ? "Saving..." : "Save Record"}
                    </button>
                </div>
            </div>

            <div className="space-y-8 bg-card border border-border rounded-lg p-6">
                {/* 1. Employee Details */}
                <section>
                    <h2 className="text-lg font-semibold border-b border-border pb-2 mb-4 text-foreground">1. Employee Details</h2>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div className="md:col-span-3 mb-2 flex items-center gap-2">
                            <input 
                                type="checkbox" 
                                id="isActive"
                                checked={formData.isActive}
                                onChange={(e) => setFormData(prev => ({ ...prev, isActive: e.target.checked }))}
                                className="w-4 h-4 accent-[#101828] border-border rounded"
                            />
                            <label htmlFor="isActive" className="text-sm font-medium text-foreground">Active Employee</label>
                        </div>
                        {renderInput("Employee Number", "employeeNumber")}
                        {renderInput(`Employee Name (As per ${countryProfile.nationalIdLabel})`, "employeeName")}
                        {renderInput("Designation", "designation")}
                        {renderInput("Gross Salary", "grossSalary")}
                        {renderInput("Mother's Maiden Name", "mothersMaidenName")}
                        {renderInput("Place of Birth", "placeOfBirth")}
                        {renderInput("Email Address", "emailAddress", "email")}
                        {renderInput("Office Phone No", "officePhoneNo")}
                        {renderInput("Mobile Network", "mobileNetwork", "text", countryCode === "PK" ? ["Mobilink", "Telenor", "Ufone", "Zong"] : undefined)}
                        {renderInput("Mobile Number", "mobileNumber")}
                        <div className="md:col-span-2">{renderInput("Mailing Address", "mailingAddress")}</div>
                        {renderInput("Account Branch Code", "accountBranchCode")}
                    </div>
                </section>

                {/* 2. National / Gov ID Details */}
                <section>
                    <h2 className="text-lg font-semibold border-b pb-2 mb-4 text-foreground">2. {countryProfile.nationalIdLabel} & Address Details</h2>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        {renderInput(`Employee ${countryProfile.nationalIdLabel}`, "employeeCnicNumber")}
                        {renderInput("Father / Husband Name", "fatherHusbandName")}
                        {renderInput("Gender", "gender", "text", ["Male", "Female", "Other"])}
                        {renderInput("Date of Birth", "dateOfBirth", "date")}
                        {renderInput("Date of Issue", "dateOfIssue", "date")}
                        {renderInput("Expiry Date", "expiryDate", "date")}
                        <div className="md:col-span-2">{renderInput("Present Address", "presentAddress")}</div>
                        {renderInput("PA District City", "paDistrictCity")}
                        <div className="md:col-span-3">{renderInput("Permanent Address", "permanentAddress")}</div>
                    </div>
                </section>

                {/* 3. Next of KIN */}
                <section>
                    <h2 className="text-lg font-semibold border-b pb-2 mb-4 text-foreground">3. Next of KIN</h2>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {renderInput("Full Name", "kinFullName")}
                        {renderInput(`${countryProfile.nationalIdLabel} Number`, "kinCnicNumber")}
                        {renderInput("Relationship", "kinRelationship")}
                        {renderInput("Mobile Number", "kinMobileNumber")}
                    </div>
                </section>

                {/* 4. Attachments */}
                <section>
                    <h2 className="text-lg font-semibold border-b border-border pb-2 mb-4 text-foreground">4. Attachments</h2>
                    <div className="space-y-4">
                        <input
                            type="file"
                            multiple
                            onChange={(e) => {
                                if (e.target.files) {
                                    setAttachments(Array.from(e.target.files));
                                }
                            }}
                            className="block w-full text-sm text-muted-foreground file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border file:border-border file:text-sm file:font-medium file:bg-muted file:text-foreground hover:file:bg-muted/80"
                        />
                        {attachments.length > 0 && (
                            <ul className="text-sm list-disc pl-5">
                                {attachments.map((file, i) => (
                                    <li key={i}>{file.name}</li>
                                ))}
                            </ul>
                        )}
                        {/* Display existing attachments if editing */}
                        {(formData as any).attachments?.length > 0 && (
                            <div className="mt-2">
                                <span className="text-xs font-semibold text-muted-foreground">Existing Attachments:</span>
                                <ul className="text-sm list-disc pl-5 mt-1">
                                    {(formData as any).attachments.map((url: string, i: number) => (
                                        <li key={i}>
                                            <a href={url} target="_blank" rel="noreferrer" className="text-foreground underline hover:opacity-80">
                                                Attachment {i + 1}
                                            </a>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )}
                    </div>
                </section>
            </div>

            <div className="mt-8 flex justify-between items-center border-t border-border pt-6">
                <Link to="/hr/employees" className="text-muted-foreground hover:text-foreground flex items-center gap-2 text-sm font-medium">
                    <List size={16} /> Go to Employee Details List
                </Link>
                <button onClick={handleSave} disabled={isSaving} className="px-4 py-2 bg-[#e42b0c] text-white rounded-lg text-sm font-medium hover:opacity-90 disabled:opacity-50">
                    {isSaving ? "Saving..." : "Save Record"}
                </button>
            </div>
        </div>
    );
}
