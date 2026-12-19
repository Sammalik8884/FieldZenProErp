import { useState, useEffect, useMemo, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import {
    Users,
    Download,
    Eye,
    FileSignature,
    Plus,
    Wrench,
    Search,
    Loader2,
    FileText,
    Trash2,
    FileCheck,
    AlertTriangle,
    ClipboardCheck,
    GraduationCap,
    HardHat,
    Package,
    Mail,
    ShieldAlert,
    Layers,
    Compass,
    RefreshCw,
} from "lucide-react";
import { toast } from "react-hot-toast";

import { ProjectScopeModal } from "../components/common/ProjectScopeModal";
import { ToolsListModal } from "../components/common/ToolsListModal";
import { MaterialReceivingModal } from "../components/common/MaterialReceivingModal";
import { DailyProgressReportModal } from "../components/common/DailyProgressReportModal";
import { dprService, DailyProgressReportDto } from "../services/dprService";
import { DprDetailsModal, DprViewMode } from "../components/common/DprDetailsModal";
import { ErrorBoundary } from "../components/common/ErrorBoundary";
import {
    projectSpotCheckSiteService,
    ProjectSpotCheckSite,
} from "../services/projectSpotCheckSiteService";
import { ProjectSpotCheckSiteModal } from "../components/common/ProjectSpotCheckSiteModal";
import { ConfirmModal } from "../components/common/ConfirmModal";
import { siteService } from "../services/siteService";
import { useAuth } from "../auth/AuthContext";
import { buildCityOptions } from "../utils/cityOptions";
import { SiteDto } from "../types/site";
import {
    materialReceivingService,
    MaterialReceivingFormDto,
} from "../services/materialReceivingService";
import MomMeetingModal from "../components/MomMeetingModal";
import momMeetingService, { MomMeetingDto } from "../services/momMeetingService";
import MeetingMinutesExecutionModal from "../components/MeetingMinutesExecutionModal";
import meetingMinutesExecutionService, {
    MeetingMinutesExecutionDto,
} from "../services/meetingMinutesExecutionService";
import { itemProcurementService, ItemProcurementDto } from "../services/itemProcurementService";
import { ItemProcurementModal } from "../components/common/ItemProcurementModal";
import { ItemProcurementDetailsModal } from "../components/common/ItemProcurementDetailsModal";
import { siteDocumentService, SiteDocumentDto } from "../services/siteDocumentService";
import { ProjectTechnicalHandoverModal } from "../components/common/ProjectTechnicalHandoverModal";
import projectTechnicalHandoverService, {
    ProjectTechnicalHandoverDto,
} from "../services/projectTechnicalHandoverService";
import ToolBoxTalkModal from "../components/common/ToolBoxTalkModal";
import TrainingDetailModal from "../components/common/TrainingDetailModal";
import { toolBoxTalkService, ToolBoxTalkDto } from "../services/toolBoxTalkService";
import { trainingDetailService, TrainingDetailDto } from "../services/trainingDetailService";
import { IncidentRecordModal } from "../components/common/IncidentRecordModal";
import { incidentRecordService, IncidentRecord } from "../services/incidentRecordService";


export type DocumentTabId =
    | "scope"
    | "dpr"
    | "procurement"
    | "handover"
    | "material"
    | "tools"
    | "spot-check"
    | "mom"
    | "mom-exec"
    | "incidents"
    | "toolbox"
    | "training"
    | "letters"
    | "approvals"
    | "rfi"
    | "drawings"
    | "risk"
    | "boq";

type DocumentDomainGroup = "all" | "operations" | "engineering" | "meetings" | "hse";

interface GroupedSiteDoc {
    id: number;
    siteId: number;
    siteName: string;
    customerId?: number;
    customerName?: string;
    secondaryCustomerId?: number;
    secondaryCustomerName?: string;
    documentType: string;
    createdAt: string;
    documents: SiteDocumentDto[];
}

function groupSiteDocuments(docs: SiteDocumentDto[]): GroupedSiteDoc[] {
    const sorted = [...docs].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    const grouped: GroupedSiteDoc[] = [];
    sorted.forEach((doc) => {
        const group = grouped.find(
            (g) =>
                g.siteId === doc.siteId &&
                g.customerId === doc.customerId &&
                g.secondaryCustomerId === doc.secondaryCustomerId &&
                g.documentType === doc.documentType &&
                Math.abs(new Date(g.createdAt).getTime() - new Date(doc.createdAt).getTime()) <
                    60000
        );
        if (group) {
            group.documents.push(doc);
        } else {
            grouped.push({
                id: grouped.length + 1,
                siteId: doc.siteId,
                siteName: doc.siteName,
                customerId: doc.customerId,
                customerName: doc.customerName,
                secondaryCustomerId: doc.secondaryCustomerId,
                secondaryCustomerName: doc.secondaryCustomerName,
                documentType: doc.documentType,
                createdAt: doc.createdAt,
                documents: [doc],
            });
        }
    });
    return grouped;
}

const VALID_TAB_IDS: ReadonlySet<string> = new Set<DocumentTabId>([
    "scope",
    "dpr",
    "procurement",
    "handover",
    "material",
    "tools",
    "spot-check",
    "mom",
    "mom-exec",
    "incidents",
    "toolbox",
    "training",
    "letters",
    "approvals",
    "rfi",
    "drawings",
    "risk",
    "boq",
]);

function normalizeTabParam(raw: string | null): DocumentTabId {
    if (!raw) return "scope";
    const lower = raw.trim().toLowerCase();
    if (VALID_TAB_IDS.has(lower)) return lower as DocumentTabId;
    if (lower === "incident" || lower === "incident-records") return "incidents";
    if (lower === "spotcheck") return "spot-check";
    if (lower === "tbt" || lower === "tool-box") return "toolbox";
    if (lower === "material-receiving") return "material";
    if (lower === "mom-execution") return "mom-exec";
    return "scope";
}

export const ProjectDocumentsPage = () => {
    const [searchParams, setSearchParams] = useSearchParams();
    const { countryProfile } = useAuth();
    const defaultCity = countryProfile.sampleCities[0];
    const activeTab = normalizeTabParam(searchParams.get("tab"));

    const [domainFilter, setDomainFilter] = useState<DocumentDomainGroup>("all");
    const [categoryQuery, setCategoryQuery] = useState("");
    const [recordQuery, setRecordQuery] = useState("");
    const [showAllSections, setShowAllSections] = useState(false);

    const handleSelectTab = (tabId: DocumentTabId) => {
        setShowAllSections(false);
        setRecordQuery("");
        setSearchParams({ tab: tabId }, { replace: true });
    };

    // Generic Confirm Modal State
    const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
    const [confirmAction, setConfirmAction] = useState<{
        title: string;
        message: string;
        onConfirm: () => void;
    } | null>(null);

    // Sites State (shared by DPR, Material Receiving, Item Procurement)
    const [sites, setSites] = useState<SiteDto[]>([]);

    // Tools List (City-based) State
    const [selectedLocation, setSelectedLocation] = useState<string>(defaultCity);
    const [customCity, setCustomCity] = useState("");
    const [toolsLists, setToolsLists] = useState<MaterialReceivingFormDto[]>([]);
    const [isLoadingTools, setIsLoadingTools] = useState(false);

    // Material Receiving (Project Tool Site) State
    const [materialSiteId, setMaterialSiteId] = useState<number | "">("");
    const [materialReceivingLists, setMaterialReceivingLists] = useState<
        MaterialReceivingFormDto[]
    >([]);
    const [isLoadingMaterialReceiving, setIsLoadingMaterialReceiving] = useState(false);

    // DPR State
    const [dprSiteId, setDprSiteId] = useState<number | "">("");
    const [dprLists, setDprLists] = useState<DailyProgressReportDto[]>([]);
    const [isLoadingDpr, setIsLoadingDpr] = useState(false);
    const [selectedReportForDetails, setSelectedReportForDetails] = useState<any>(null);
    const [dprViewMode, setDprViewMode] = useState<DprViewMode>(null);
    const [dprToDelete, setDprToDelete] = useState<number | null>(null);

    // Spot Check Site State
    const [showSpotCheckSiteModal, setShowSpotCheckSiteModal] = useState(false);
    const [selectedSpotCheckSite, setSelectedSpotCheckSite] =
        useState<ProjectSpotCheckSite | null>(null);
    const [isSpotCheckSiteViewOnly, setIsSpotCheckSiteViewOnly] = useState(false);
    const [spotCheckSiteList, setSpotCheckSiteList] = useState<ProjectSpotCheckSite[]>([]);
    const [isLoadingSpotCheckSite, setIsLoadingSpotCheckSite] = useState(false);

    // MOM State
    const [showMomModal, setShowMomModal] = useState(false);
    const [momMeetings, setMomMeetings] = useState<MomMeetingDto[]>([]);
    const [isLoadingMom, setIsLoadingMom] = useState(false);
    const [selectedMom, setSelectedMom] = useState<MomMeetingDto | null>(null);
    const [isMomViewOnly, setIsMomViewOnly] = useState(false);
    const [momToDelete, setMomToDelete] = useState<number | null>(null);

    // MOM Execution State
    const [showMomExecutionModal, setShowMomExecutionModal] = useState(false);
    const [momExecutionMeetings, setMomExecutionMeetings] = useState<
        MeetingMinutesExecutionDto[]
    >([]);
    const [isLoadingMomExecution, setIsLoadingMomExecution] = useState(false);
    const [selectedMomExecution, setSelectedMomExecution] =
        useState<MeetingMinutesExecutionDto | null>(null);
    const [isMomExecutionViewOnly, setIsMomExecutionViewOnly] = useState(false);
    const [momExecutionToDelete, setMomExecutionToDelete] = useState<number | null>(null);

    // Uploaded Site Documents State (Scope, Letters, Approvals, Drawings, Risk, RFI, BOQ)
    const [isLoadingSiteDocs, setIsLoadingSiteDocs] = useState(false);
    const [scopeDocsList, setScopeDocsList] = useState<GroupedSiteDoc[]>([]);
    const [lettersList, setLettersList] = useState<GroupedSiteDoc[]>([]);
    const [materialApprovalsList, setMaterialApprovalsList] = useState<GroupedSiteDoc[]>([]);
    const [approvedDrawingsList, setApprovedDrawingsList] = useState<GroupedSiteDoc[]>([]);
    const [riskAssessmentList, setRiskAssessmentList] = useState<GroupedSiteDoc[]>([]);
    const [projectRfiWorkList, setProjectRfiWorkList] = useState<GroupedSiteDoc[]>([]);
    const [boqDocsList, setBoqDocsList] = useState<GroupedSiteDoc[]>([]);

    // Tool Box Talk State
    const [showToolBoxTalkModal, setShowToolBoxTalkModal] = useState(false);
    const [toolBoxTalkList, setToolBoxTalkList] = useState<ToolBoxTalkDto[]>([]);
    const [isLoadingToolBoxTalk, setIsLoadingToolBoxTalk] = useState(false);
    const [toolBoxTalkEditId, setToolBoxTalkEditId] = useState<number | undefined>();

    // Training Details State
    const [showTrainingDetailModal, setShowTrainingDetailModal] = useState(false);
    const [trainingDetailList, setTrainingDetailList] = useState<TrainingDetailDto[]>([]);
    const [isLoadingTrainingDetail, setIsLoadingTrainingDetail] = useState(false);
    const [trainingDetailEditId, setTrainingDetailEditId] = useState<number | undefined>();

    // Incident Record State
    const [showIncidentRecordModal, setShowIncidentRecordModal] = useState(false);
    const [incidentRecordList, setIncidentRecordList] = useState<IncidentRecord[]>([]);
    const [isLoadingIncidentRecord, setIsLoadingIncidentRecord] = useState(false);
    const [selectedIncidentRecord, setSelectedIncidentRecord] = useState<IncidentRecord | null>(
        null
    );
    const [isIncidentRecordViewOnly, setIsIncidentRecordViewOnly] = useState(false);

    // Project Technical Handover State
    const [showHandoverModal, setShowHandoverModal] = useState(false);
    const [handoverList, setHandoverList] = useState<ProjectTechnicalHandoverDto[]>([]);
    const [isLoadingHandover, setIsLoadingHandover] = useState(false);
    const [selectedHandover, setSelectedHandover] =
        useState<ProjectTechnicalHandoverDto | null>(null);
    const [isHandoverViewOnly, setIsHandoverViewOnly] = useState(false);
    const [handoverToDelete, setHandoverToDelete] = useState<number | null>(null);

    // Item Procurement State
    const [showProcurementModal, setShowProcurementModal] = useState(false);
    const [procurementList, setProcurementList] = useState<ItemProcurementDto[]>([]);
    const [isLoadingProcurement, setIsLoadingProcurement] = useState(false);
    const [selectedProcurement, setSelectedProcurement] = useState<ItemProcurementDto | null>(
        null
    );
    const [showProcurementDetails, setShowProcurementDetails] = useState(false);
    const [procurementToDelete, setProcurementToDelete] = useState<number | null>(null);

    /* ─── Data Fetchers ─── */
    const fetchSites = useCallback(async () => {
        try {
            const data = await siteService.getAll();
            setSites(data || []);
        } catch (error) {
            console.error("Failed to fetch sites:", error);
        }
    }, []);

    const fetchSpotCheckSites = useCallback(async () => {
        setIsLoadingSpotCheckSite(true);
        try {
            const data = await projectSpotCheckSiteService.getAll();
            setSpotCheckSiteList(data || []);
        } catch (error) {
            console.error("Failed to fetch spot check sites:", error);
        } finally {
            setIsLoadingSpotCheckSite(false);
        }
    }, []);

    const fetchIncidentRecords = useCallback(async () => {
        setIsLoadingIncidentRecord(true);
        try {
            const data = await incidentRecordService.getAll();
            setIncidentRecordList(data || []);
        } catch (error) {
            console.error("Failed to fetch incident records", error);
        } finally {
            setIsLoadingIncidentRecord(false);
        }
    }, []);

    const fetchToolBoxTalks = useCallback(async () => {
        setIsLoadingToolBoxTalk(true);
        try {
            const data = await toolBoxTalkService.getAll();
            setToolBoxTalkList(data || []);
        } catch (error) {
            console.error("Failed to load Tool Box Talks", error);
        } finally {
            setIsLoadingToolBoxTalk(false);
        }
    }, []);

    const fetchTrainingDetails = useCallback(async () => {
        setIsLoadingTrainingDetail(true);
        try {
            const data = await trainingDetailService.getAll();
            setTrainingDetailList(data || []);
        } catch (error) {
            console.error("Failed to load Training Details", error);
        } finally {
            setIsLoadingTrainingDetail(false);
        }
    }, []);

    const fetchHandovers = useCallback(async () => {
        setIsLoadingHandover(true);
        try {
            const data = await projectTechnicalHandoverService.getAll();
            setHandoverList(data || []);
        } catch (error) {
            console.error("Failed to load Project Technical Handovers", error);
        } finally {
            setIsLoadingHandover(false);
        }
    }, []);

    const fetchProcurements = useCallback(async () => {
        setIsLoadingProcurement(true);
        try {
            const data = await itemProcurementService.getAll();
            setProcurementList(data || []);
        } catch (error) {
            console.error("Failed to load Item Procurements", error);
        } finally {
            setIsLoadingProcurement(false);
        }
    }, []);

    const fetchMomMeetings = useCallback(async () => {
        setIsLoadingMom(true);
        try {
            const data = await momMeetingService.getAllMeetings();
            setMomMeetings(data || []);
        } catch (error) {
            console.error("Failed to load MOM lists", error);
        } finally {
            setIsLoadingMom(false);
        }
    }, []);

    const fetchMomExecutionMeetings = useCallback(async () => {
        setIsLoadingMomExecution(true);
        try {
            const data = await meetingMinutesExecutionService.getAllMeetings();
            setMomExecutionMeetings(data || []);
        } catch (error) {
            console.error("Failed to load MOM Execution lists", error);
        } finally {
            setIsLoadingMomExecution(false);
        }
    }, []);

    const fetchSiteDocuments = useCallback(async () => {
        setIsLoadingSiteDocs(true);
        try {
            const data = (await siteDocumentService.getAllDocuments()) || [];

            setScopeDocsList(
                groupSiteDocuments(data.filter((d) => d.documentType === "Project Scope"))
            );
            setLettersList(
                groupSiteDocuments(
                    data.filter((d) =>
                        [
                            "Letters/Communication",
                            "Letters/Communication By Mytech",
                            "Letters/Communication By FieldZenPro",
                        ].includes(d.documentType)
                    )
                )
            );
            setMaterialApprovalsList(
                groupSiteDocuments(data.filter((d) => d.documentType === "Material Approvals"))
            );
            setApprovedDrawingsList(
                groupSiteDocuments(
                    data.filter((d) =>
                        [
                            "Project Approved Project As built drawings",
                            "Project Drawings IFC",
                        ].includes(d.documentType)
                    )
                )
            );
            setRiskAssessmentList(
                groupSiteDocuments(
                    data.filter((d) => d.documentType === "Project Risk Assessment Form")
                )
            );
            setProjectRfiWorkList(
                groupSiteDocuments(data.filter((d) => d.documentType === "Project RFI WORK (RAR)"))
            );
            setBoqDocsList(
                groupSiteDocuments(data.filter((d) => d.documentType === "Project BOQ"))
            );
        } catch (error) {
            console.error("Failed to fetch site documents", error);
        } finally {
            setIsLoadingSiteDocs(false);
        }
    }, []);

    const fetchToolsLists = useCallback(async (location: string) => {
        if (!location) return;
        setIsLoadingTools(true);
        try {
            const data = await materialReceivingService.getFormsByLocation(location);
            setToolsLists(data || []);
        } catch (error) {
            console.error("Failed to load tools lists", error);
        } finally {
            setIsLoadingTools(false);
        }
    }, []);

    const fetchMaterialReceivingLists = useCallback(async (siteId: number) => {
        setIsLoadingMaterialReceiving(true);
        try {
            const data = await materialReceivingService.getFormsBySiteId(siteId);
            setMaterialReceivingLists(data || []);
        } catch (error) {
            console.error("Failed to load material receiving lists", error);
        } finally {
            setIsLoadingMaterialReceiving(false);
        }
    }, []);

    const fetchDprLists = useCallback(async (siteId: number) => {
        setIsLoadingDpr(true);
        try {
            const data = await dprService.getBySiteId(siteId);
            setDprLists(data || []);
        } catch (error) {
            console.error("Failed to load dpr lists", error);
        } finally {
            setIsLoadingDpr(false);
        }
    }, []);

    // Initial parallel hydration so badge counts and active tables appear immediately without extra clicks
    useEffect(() => {
        fetchSites();
        fetchSiteDocuments();
        fetchProcurements();
        fetchHandovers();
        fetchSpotCheckSites();
        fetchMomMeetings();
        fetchMomExecutionMeetings();
        fetchIncidentRecords();
        fetchToolBoxTalks();
        fetchTrainingDetails();
        fetchToolsLists(defaultCity);
    }, [
        defaultCity,
        fetchSites,
        fetchSiteDocuments,
        fetchProcurements,
        fetchHandovers,
        fetchSpotCheckSites,
        fetchMomMeetings,
        fetchMomExecutionMeetings,
        fetchIncidentRecords,
        fetchToolBoxTalks,
        fetchTrainingDetails,
        fetchToolsLists,
    ]);

    // Window custom event listeners from modals
    useEffect(() => {
        const handleRefreshMaterial = () => {
            if (materialSiteId) fetchMaterialReceivingLists(Number(materialSiteId));
        };
        window.addEventListener("REFRESH_MATERIAL_RECEIVING_LIST", handleRefreshMaterial);
        return () =>
            window.removeEventListener("REFRESH_MATERIAL_RECEIVING_LIST", handleRefreshMaterial);
    }, [materialSiteId, fetchMaterialReceivingLists]);

    useEffect(() => {
        const handleRefreshDpr = () => {
            if (dprSiteId) fetchDprLists(Number(dprSiteId));
        };
        window.addEventListener("REFRESH_DPR_LIST", handleRefreshDpr);
        return () => window.removeEventListener("REFRESH_DPR_LIST", handleRefreshDpr);
    }, [dprSiteId, fetchDprLists]);

    useEffect(() => {
        const handleRefreshTools = () => {
            if (selectedLocation) fetchToolsLists(selectedLocation);
        };
        window.addEventListener("REFRESH_TOOLS_LIST", handleRefreshTools);
        return () => window.removeEventListener("REFRESH_TOOLS_LIST", handleRefreshTools);
    }, [selectedLocation, fetchToolsLists]);

    useEffect(() => {
        const handleRefreshDocs = () => {
            fetchSiteDocuments();
        };
        window.addEventListener("REFRESH_SITE_DOCUMENTS", handleRefreshDocs);
        window.addEventListener("REFRESH_PROJECT_DOCUMENTS", handleRefreshDocs);
        return () => {
            window.removeEventListener("REFRESH_SITE_DOCUMENTS", handleRefreshDocs);
            window.removeEventListener("REFRESH_PROJECT_DOCUMENTS", handleRefreshDocs);
        };
    }, [fetchSiteDocuments]);

    /* ─── Action Handlers ─── */
    const cityOptions = useMemo(() => {
        const options = buildCityOptions(
            countryProfile,
            sites.map((s) => s.city)
        );
        const current = selectedLocation.trim();
        if (current && !options.some((o) => o.toLowerCase() === current.toLowerCase())) {
            options.push(current);
        }
        return options;
    }, [countryProfile, sites, selectedLocation]);

    const handleCustomCityGo = () => {
        const city = customCity.trim();
        if (!city) return;
        handleLocationSelect(city);
        setCustomCity("");
    };

    const handleLocationSelect = (loc: string) => {
        setSelectedLocation(loc);
        fetchToolsLists(loc);
    };

    const handleMaterialSiteSelect = (siteId: number | "") => {
        setMaterialSiteId(siteId);
        if (siteId) fetchMaterialReceivingLists(Number(siteId));
        else setMaterialReceivingLists([]);
    };

    const handleDprSiteSelect = (siteId: number | "") => {
        setDprSiteId(siteId);
        if (siteId) fetchDprLists(Number(siteId));
        else setDprLists([]);
    };

    const confirmDeleteSpotCheckSite = async (id: number) => {
        try {
            await projectSpotCheckSiteService.delete(id);
            toast.success("Project spot check site deleted successfully!");
            fetchSpotCheckSites();
        } catch (error) {
            console.error("Failed to delete spot check site", error);
            toast.error("Failed to delete spot check site");
        }
    };

    const confirmDeleteDpr = async () => {
        if (!dprToDelete) return;
        try {
            await dprService.delete(dprToDelete);
            toast.success("Report deleted successfully!");
            if (dprSiteId) fetchDprLists(Number(dprSiteId));
        } catch {
            toast.error("Failed to delete report");
        } finally {
            setDprToDelete(null);
        }
    };

    const confirmDeleteAttendee = async (attendeeId: number) => {
        try {
            await toolBoxTalkService.deleteAttendee(attendeeId);
            toast.success("Attendee removed successfully!");
            fetchToolBoxTalks();
        } catch {
            toast.error("Failed to remove attendee");
        }
    };

    const handleUpdateAttendeeStatus = async (
        attendeeId: number,
        name: string,
        status: string
    ) => {
        try {
            await toolBoxTalkService.updateAttendee(attendeeId, {
                employeeName: name,
                status,
                id: attendeeId,
                toolBoxTalkId: 0,
            });
            toast.success("Attendee updated successfully!");
            fetchToolBoxTalks();
        } catch {
            toast.error("Failed to update attendee");
        }
    };

    const confirmDeleteParticipant = async (participantId: number) => {
        try {
            await trainingDetailService.deleteParticipant(participantId);
            toast.success("Participant removed successfully!");
            fetchTrainingDetails();
        } catch {
            toast.error("Failed to remove participant");
        }
    };

    const handleUpdateParticipantStatus = async (
        participantId: number,
        name: string,
        status: string
    ) => {
        try {
            await trainingDetailService.updateParticipant(participantId, { name, status });
            toast.success("Participant status updated!");
            fetchTrainingDetails();
        } catch {
            toast.error("Failed to update status");
        }
    };

    const handleOpenIncidentRecord = (record?: IncidentRecord, isViewOnly = false) => {
        setSelectedIncidentRecord(record || null);
        setIsIncidentRecordViewOnly(isViewOnly);
        setShowIncidentRecordModal(true);
    };

    const confirmDeleteHandover = async () => {
        if (!handoverToDelete) return;
        try {
            await projectTechnicalHandoverService.delete(handoverToDelete);
            toast.success("Handover deleted successfully!");
            fetchHandovers();
        } catch {
            toast.error("Failed to delete handover");
        } finally {
            setHandoverToDelete(null);
        }
    };

    const handleProcurementSubmit = async (data: any) => {
        try {
            if (selectedProcurement) {
                await itemProcurementService.update(selectedProcurement.id, data);
                toast.success("Item Procurement updated successfully!");
            } else {
                await itemProcurementService.create(data);
                toast.success("Item Procurement created successfully!");
            }
            setShowProcurementModal(false);
            fetchProcurements();
        } catch (error: any) {
            console.error("Failed to save Item Procurement", error);
            toast.error("Failed to save Item Procurement.");
            throw error;
        }
    };

    const confirmDeleteProcurement = async () => {
        if (!procurementToDelete) return;
        try {
            await itemProcurementService.delete(procurementToDelete);
            toast.success("Procurement deleted successfully!");
            fetchProcurements();
        } catch {
            toast.error("Failed to delete procurement");
        } finally {
            setProcurementToDelete(null);
        }
    };

    const handleMomSubmit = async (data: any) => {
        try {
            await momMeetingService.createMeeting(data);
            toast.success("Minutes of Meeting saved successfully!");
            setShowMomModal(false);
            fetchMomMeetings();
        } catch (error: any) {
            console.error("Failed to create MOM", error);
            toast.error(
                error?.response?.data?.message ||
                    error?.response?.data?.detail ||
                    "Failed to create MOM. Please try again."
            );
            throw error;
        }
    };

    const handleViewMom = (meeting: MomMeetingDto) => {
        setSelectedMom(meeting);
        setIsMomViewOnly(true);
        setShowMomModal(true);
    };

    const handleEditMom = (meeting: MomMeetingDto) => {
        setSelectedMom(meeting);
        setIsMomViewOnly(false);
        setShowMomModal(true);
    };

    const confirmDeleteMom = async () => {
        if (!momToDelete) return;
        try {
            await momMeetingService.deleteMeeting(momToDelete);
            toast.success("Meeting deleted successfully!");
            fetchMomMeetings();
        } catch {
            toast.error("Failed to delete meeting");
        } finally {
            setMomToDelete(null);
        }
    };

    const handleMomExecutionSubmit = async (data: any) => {
        try {
            if (selectedMomExecution) {
                await meetingMinutesExecutionService.updateMeeting(selectedMomExecution.id, data);
                toast.success("Minutes of Execution Meeting updated successfully!");
            } else {
                await meetingMinutesExecutionService.createMeeting(data);
                toast.success("Minutes of Execution Meeting saved successfully!");
            }
            setShowMomExecutionModal(false);
            fetchMomExecutionMeetings();
        } catch (error: any) {
            console.error("Failed to save MOM Execution", error);
            toast.error(
                error?.response?.data?.message ||
                    error?.response?.data?.detail ||
                    "Failed to save MOM Execution. Please try again."
            );
            throw error;
        }
    };

    const handleViewMomExecution = (meeting: MeetingMinutesExecutionDto) => {
        setSelectedMomExecution(meeting);
        setIsMomExecutionViewOnly(true);
        setShowMomExecutionModal(true);
    };

    const handleEditMomExecution = (meeting: MeetingMinutesExecutionDto) => {
        setSelectedMomExecution(meeting);
        setIsMomExecutionViewOnly(false);
        setShowMomExecutionModal(true);
    };

    const confirmDeleteMomExecution = async () => {
        if (!momExecutionToDelete) return;
        try {
            await meetingMinutesExecutionService.deleteMeeting(momExecutionToDelete);
            toast.success("Meeting deleted successfully!");
            fetchMomExecutionMeetings();
        } catch {
            toast.error("Failed to delete meeting");
        } finally {
            setMomExecutionToDelete(null);
        }
    };

    const openGenericUploadModal = (documentType: string) => {
        window.dispatchEvent(
            new CustomEvent("OPEN_PROJECT_DOCUMENT_MODAL", { detail: { documentType } })
        );
    };

    /* ─── Category Registry for Tabbed Document Control Deck ─── */
    const tbtAttendeeCount = useMemo(
        () => toolBoxTalkList.reduce((acc, t) => acc + (t.attendees?.length || 0), 0),
        [toolBoxTalkList]
    );
    const trainingParticipantCount = useMemo(
        () => trainingDetailList.reduce((acc, t) => acc + (t.participants?.length || 0), 0),
        [trainingDetailList]
    );

    const categories = useMemo(
        () => [
            {
                id: "scope" as DocumentTabId,
                label: "Project Scope",
                shortLabel: "Scope",
                group: "engineering" as DocumentDomainGroup,
                icon: FileSignature,
                count: scopeDocsList.length,
                description: "Project scope definitions linked to site & customer",
                ctaLabel: "Upload Scope",
                onCreate: () => openGenericUploadModal("Project Scope"),
            },
            {
                id: "dpr" as DocumentTabId,
                label: "Daily Progress (DPR)",
                shortLabel: "DPR",
                group: "operations" as DocumentDomainGroup,
                icon: ClipboardCheck,
                count: dprSiteId ? dprLists.length : null,
                description: "Daily site progress, manpower, activities & items",
                ctaLabel: "Create DPR",
                onCreate: () => window.dispatchEvent(new CustomEvent("OPEN_DPR_MODAL")),
            },
            {
                id: "procurement" as DocumentTabId,
                label: "Item Procurement",
                shortLabel: "Procurement",
                group: "operations" as DocumentDomainGroup,
                icon: Package,
                count: procurementList.length,
                description: "Site item procurement requests & PDF exports",
                ctaLabel: "Create Procurement",
                onCreate: () => {
                    setSelectedProcurement(null);
                    fetchSites();
                    setShowProcurementModal(true);
                },
            },
            {
                id: "handover" as DocumentTabId,
                label: "Technical Handover",
                shortLabel: "Handover",
                group: "engineering" as DocumentDomainGroup,
                icon: FileText,
                count: handoverList.length,
                description: "Technical handover sign-offs with site & customer",
                ctaLabel: "Create Handover",
                onCreate: () => {
                    setSelectedHandover(null);
                    setIsHandoverViewOnly(false);
                    setShowHandoverModal(true);
                },
            },
            {
                id: "material" as DocumentTabId,
                label: "Project Tool Site",
                shortLabel: "Material / Site Tools",
                group: "operations" as DocumentDomainGroup,
                icon: Wrench,
                count: materialSiteId ? materialReceivingLists.length : null,
                description: "Site material receiving & tool dispatch forms",
                ctaLabel: "Create Site Form",
                onCreate: () =>
                    window.dispatchEvent(new CustomEvent("OPEN_MATERIAL_RECEIVING_MODAL")),
            },
            {
                id: "tools" as DocumentTabId,
                label: "Tools List (City)",
                shortLabel: "Tools List",
                group: "operations" as DocumentDomainGroup,
                icon: Wrench,
                count: toolsLists.length,
                description: "Regional tools inventory by city hub",
                ctaLabel: "Create Tools List",
                onCreate: () => window.dispatchEvent(new CustomEvent("OPEN_TOOLS_LIST_MODAL")),
            },
            {
                id: "spot-check" as DocumentTabId,
                label: "Spot Check Site",
                shortLabel: "Spot Check",
                group: "operations" as DocumentDomainGroup,
                icon: FileCheck,
                count: spotCheckSiteList.length,
                description: "Site quality spot checks & multi-file evidence",
                ctaLabel: "Create Spot Check",
                onCreate: () => {
                    setSelectedSpotCheckSite(null);
                    setIsSpotCheckSiteViewOnly(false);
                    setShowSpotCheckSiteModal(true);
                },
            },
            {
                id: "mom" as DocumentTabId,
                label: "Minutes of Meeting",
                shortLabel: "MOM Closure",
                group: "meetings" as DocumentDomainGroup,
                icon: Users,
                count: momMeetings.length,
                description: "Meeting closure minutes & attendee tracking",
                ctaLabel: "Create MOM",
                onCreate: () => {
                    setSelectedMom(null);
                    setIsMomViewOnly(false);
                    setShowMomModal(true);
                },
            },
            {
                id: "mom-exec" as DocumentTabId,
                label: "MOM Execution",
                shortLabel: "MOM Exec",
                group: "meetings" as DocumentDomainGroup,
                icon: Users,
                count: momExecutionMeetings.length,
                description: "Execution meeting minutes & action items",
                ctaLabel: "Create MOM Execution",
                onCreate: () => {
                    setSelectedMomExecution(null);
                    setIsMomExecutionViewOnly(false);
                    setShowMomExecutionModal(true);
                },
            },
            {
                id: "incidents" as DocumentTabId,
                label: "Incident Records",
                shortLabel: "Incidents",
                group: "hse" as DocumentDomainGroup,
                icon: AlertTriangle,
                count: incidentRecordList.length,
                description: "HSE site incident logs & corrective tracking",
                ctaLabel: "Log Incident",
                onCreate: () => handleOpenIncidentRecord(undefined, false),
            },
            {
                id: "toolbox" as DocumentTabId,
                label: "Tool Box Talk",
                shortLabel: "Tool Box Talk",
                group: "hse" as DocumentDomainGroup,
                icon: HardHat,
                count: tbtAttendeeCount,
                description: "Safety tool box talk forms & attendee roster",
                ctaLabel: "Create TBT",
                onCreate: () => {
                    setToolBoxTalkEditId(undefined);
                    setShowToolBoxTalkModal(true);
                },
            },
            {
                id: "training" as DocumentTabId,
                label: "Training Details",
                shortLabel: "Training",
                group: "hse" as DocumentDomainGroup,
                icon: GraduationCap,
                count: trainingParticipantCount,
                description: "Employee safety & technical training attendance",
                ctaLabel: "Create Training Form",
                onCreate: () => {
                    setTrainingDetailEditId(undefined);
                    setShowTrainingDetailModal(true);
                },
            },
            {
                id: "letters" as DocumentTabId,
                label: "Letters / Comms",
                shortLabel: "Letters",
                group: "meetings" as DocumentDomainGroup,
                icon: Mail,
                count: lettersList.length,
                description: "Official letters & client communications",
                ctaLabel: "Upload Letter",
                onCreate: () => openGenericUploadModal("Letters/Communication"),
            },
            {
                id: "approvals" as DocumentTabId,
                label: "Material Approvals",
                shortLabel: "Approvals",
                group: "engineering" as DocumentDomainGroup,
                icon: FileCheck,
                count: materialApprovalsList.length,
                description: "Submittal & material approval records",
                ctaLabel: "Upload Approval",
                onCreate: () => openGenericUploadModal("Material Approvals"),
            },
            {
                id: "rfi" as DocumentTabId,
                label: "Project RFI (RAR)",
                shortLabel: "RFI / RAR",
                group: "engineering" as DocumentDomainGroup,
                icon: FileSignature,
                count: projectRfiWorkList.length,
                description: "Request for Information / Work (RAR) filings",
                ctaLabel: "Upload RFI (RAR)",
                onCreate: () => openGenericUploadModal("Project RFI WORK (RAR)"),
            },
            {
                id: "drawings" as DocumentTabId,
                label: "Project Drawings",
                shortLabel: "Drawings",
                group: "engineering" as DocumentDomainGroup,
                icon: Compass,
                count: approvedDrawingsList.length,
                description: "IFC & Approved As-Built engineering drawings",
                ctaLabel: "Upload As-Built",
                onCreate: () =>
                    openGenericUploadModal("Project Approved Project As built drawings"),
            },
            {
                id: "risk" as DocumentTabId,
                label: "Risk Assessment",
                shortLabel: "Risk Form",
                group: "hse" as DocumentDomainGroup,
                icon: ShieldAlert,
                count: riskAssessmentList.length,
                description: "Project risk assessment forms by site",
                ctaLabel: "Upload Risk Form",
                onCreate: () => openGenericUploadModal("Project Risk Assessment Form"),
            },
            {
                id: "boq" as DocumentTabId,
                label: "Project BOQ",
                shortLabel: "Project BOQ",
                group: "engineering" as DocumentDomainGroup,
                icon: Layers,
                count: boqDocsList.length,
                description: "Uploaded project Bill of Quantities files",
                ctaLabel: "Upload BOQ",
                onCreate: () => openGenericUploadModal("Project BOQ"),
            },
        ],
        [
            scopeDocsList.length,
            dprSiteId,
            dprLists.length,
            procurementList.length,
            handoverList.length,
            materialSiteId,
            materialReceivingLists.length,
            toolsLists.length,
            spotCheckSiteList.length,
            momMeetings.length,
            momExecutionMeetings.length,
            incidentRecordList.length,
            tbtAttendeeCount,
            trainingParticipantCount,
            lettersList.length,
            materialApprovalsList.length,
            projectRfiWorkList.length,
            approvedDrawingsList.length,
            riskAssessmentList.length,
            boqDocsList.length,
            fetchSites,
        ]
    );

    const visibleCategories = useMemo(() => {
        const q = categoryQuery.trim().toLowerCase();
        return categories.filter((c) => {
            if (domainFilter !== "all" && c.group !== domainFilter) return false;
            if (!q) return true;
            return (
                c.label.toLowerCase().includes(q) ||
                c.shortLabel.toLowerCase().includes(q) ||
                c.description.toLowerCase().includes(q) ||
                c.id.includes(q)
            );
        });
    }, [categories, domainFilter, categoryQuery]);

    const activeCategoryMeta =
        categories.find((c) => c.id === activeTab) || categories[0];

    const matchesRecordSearch = (fields: Array<string | number | undefined | null>) => {
        const q = recordQuery.trim().toLowerCase();
        if (!q) return true;
        const hay = fields.filter(Boolean).join(" ").toLowerCase();
        return q
            .split(/\s+/)
            .filter(Boolean)
            .every((tok) => hay.includes(tok));
    };

    /* ─── Shared Grouped Site Document Table Renderer ─── */
    const renderGroupedSiteDocsTable = (
        list: GroupedSiteDoc[],
        emptyLabel: string,
        showCodeCols = false
    ) => {
        const filtered = list.filter((g) =>
            matchesRecordSearch([
                g.id,
                g.siteName,
                g.customerName,
                g.secondaryCustomerName,
                g.documentType,
                ...g.documents.map((d) => d.fileName),
            ])
        );

        if (isLoadingSiteDocs) {
            return (
                <div className="flex justify-center p-12">
                    <Loader2 className="h-7 w-7 animate-spin text-[#e42b0c]" />
                </div>
            );
        }

        if (filtered.length === 0) {
            return (
                <div className="text-center p-10 text-muted-foreground bg-background/50 border border-dashed border-border rounded-lg">
                    <FileText className="h-8 w-8 mx-auto mb-2 opacity-30" />
                    <p className="text-sm">{recordQuery ? "No matching documents." : emptyLabel}</p>
                </div>
            );
        }

        return (
            <div className="overflow-x-auto bg-card rounded-lg border border-border">
                <table className="w-full text-sm text-left">
                    <thead className="bg-muted/50 dark:bg-secondary/50 text-xs uppercase text-muted-foreground border-b border-border">
                        <tr>
                            <th className="px-4 py-3 font-semibold w-16">ID</th>
                            <th className="px-4 py-3 font-semibold">Site / Project</th>
                            <th className="px-4 py-3 font-semibold">Customer</th>
                            <th className="px-4 py-3 font-semibold">Files</th>
                            <th className="px-4 py-3 font-semibold">Uploaded</th>
                            <th className="px-4 py-3 font-semibold text-center w-28">Actions</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                        {filtered.map((group) => (
                            <tr
                                key={`${group.documentType}-${group.id}`}
                                className="hover:bg-muted/20 transition-colors"
                            >
                                <td className="px-4 py-3.5 align-top font-mono text-xs text-muted-foreground">
                                    #{group.id}
                                </td>
                                <td className="px-4 py-3.5 align-top">
                                    {showCodeCols && (
                                        <div className="text-xs text-muted-foreground">
                                            Code: {group.siteId || "-"}
                                        </div>
                                    )}
                                    <div className="font-medium text-foreground">
                                        {group.siteName || "-"}
                                    </div>
                                    <div className="text-[11px] text-muted-foreground mt-0.5">
                                        {group.documentType}
                                    </div>
                                </td>
                                <td className="px-4 py-3.5 align-top">
                                    {showCodeCols && group.customerId && (
                                        <div className="text-xs text-muted-foreground">
                                            Code: {group.customerId}
                                        </div>
                                    )}
                                    <div className="text-foreground">
                                        {group.customerName || "-"}
                                    </div>
                                    {group.secondaryCustomerName && (
                                        <span className="block text-xs text-muted-foreground mt-0.5">
                                            Authority / Sec: {group.secondaryCustomerName}
                                        </span>
                                    )}
                                </td>
                                <td className="px-4 py-3.5 align-top">
                                    <div className="flex flex-col gap-2">
                                        {group.documents.map((d) => (
                                            <a
                                                key={d.id}
                                                href={d.fileUrl}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="hover:underline font-medium text-[#e42b0c] flex items-center gap-1.5"
                                            >
                                                <FileCheck className="h-4 w-4 shrink-0" />
                                                <span className="truncate max-w-[300px]">
                                                    {d.fileName}
                                                </span>
                                            </a>
                                        ))}
                                    </div>
                                </td>
                                <td className="px-4 py-3.5 align-top text-xs text-muted-foreground whitespace-nowrap">
                                    {new Date(group.createdAt).toLocaleString()}
                                </td>
                                <td className="px-4 py-3.5 align-top">
                                    <div className="flex flex-col gap-2">
                                        {group.documents.map((d) => (
                                            <div key={d.id} className="flex justify-center gap-2.5">
                                                <a
                                                    href={d.fileUrl}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="p-1 rounded-lg hover:bg-blue-500/10 text-blue-600 dark:text-blue-400 transition-colors"
                                                    title="View"
                                                >
                                                    <Eye className="h-4 w-4" />
                                                </a>
                                                <a
                                                    href={d.downloadUrl}
                                                    className="p-1 rounded-lg hover:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 transition-colors"
                                                    title="Download"
                                                >
                                                    <Download className="h-4 w-4" />
                                                </a>
                                            </div>
                                        ))}
                                    </div>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        );
    };

    /* ─── Individual Tab Panel Renderer ─── */
    const renderTabPanel = (tabId: DocumentTabId) => {
        const meta = categories.find((c) => c.id === tabId)!;
        const Icon = meta.icon;

        return (
            <div
                key={tabId}
                className="bg-card border border-border rounded-lg shadow-xs overflow-hidden"
            >
                {/* Active Module Header Bar */}
                <div className="px-5 py-4 border-b border-border bg-muted/30 dark:bg-secondary/30 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-lg bg-[#e42b0c]/10 text-[#e42b0c] flex items-center justify-center shrink-0">
                            <Icon className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                            <div className="flex items-center gap-2">
                                <h2 className="text-lg font-bold text-foreground tracking-tight">
                                    {meta.label}
                                </h2>
                                {meta.count !== null && (
                                    <span className="px-2 py-0.5 text-xs font-bold rounded-lg bg-muted text-foreground tabular-nums">
                                        {meta.count}
                                    </span>
                                )}
                            </div>
                            <p className="text-xs text-muted-foreground">{meta.description}</p>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 ml-auto">
                        {!showAllSections && (
                            <div className="relative">
                                <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                <input
                                    type="text"
                                    value={recordQuery}
                                    onChange={(e) => setRecordQuery(e.target.value)}
                                    placeholder="Filter records..."
                                    className="bg-background border border-border rounded-lg pl-8 pr-3 py-1.5 text-xs text-foreground w-44 sm:w-56 focus:outline-none focus:ring-2 focus:ring-[#e42b0c]/25 focus:border-[#e42b0c]"
                                />
                            </div>
                        )}

                        {tabId === "drawings" && (
                            <button
                                type="button"
                                onClick={() => openGenericUploadModal("Project Drawings IFC")}
                                className="px-3 py-1.5 rounded-lg border border-border bg-background hover:bg-secondary text-foreground text-xs font-semibold flex items-center gap-1.5 transition-colors"
                            >
                                <Plus className="w-3.5 h-3.5" />
                                Upload IFC Drawing
                            </button>
                        )}

                        <button
                            type="button"
                            onClick={meta.onCreate}
                            className="px-3.5 py-1.5 rounded-lg bg-[#e42b0c] hover:bg-[#cf2609] text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                        >
                            <Plus className="w-4 h-4" />
                            {meta.ctaLabel}
                        </button>
                    </div>
                </div>

                {/* Active Module Body */}
                <div className="p-5">
                    {tabId === "scope" &&
                        renderGroupedSiteDocsTable(
                            scopeDocsList,
                            "No Project Scope documents uploaded yet. Click 'Upload Scope' to add one."
                        )}

                    {tabId === "letters" &&
                        renderGroupedSiteDocsTable(
                            lettersList,
                            "No letters or communication documents found."
                        )}

                    {tabId === "approvals" &&
                        renderGroupedSiteDocsTable(
                            materialApprovalsList,
                            "No material approvals found."
                        )}

                    {tabId === "drawings" &&
                        renderGroupedSiteDocsTable(
                            approvedDrawingsList,
                            "No IFC or Approved As-Built drawings found."
                        )}

                    {tabId === "risk" &&
                        renderGroupedSiteDocsTable(
                            riskAssessmentList,
                            "No project risk assessment forms found."
                        )}

                    {tabId === "rfi" &&
                        renderGroupedSiteDocsTable(
                            projectRfiWorkList,
                            "No Project RFI WORK (RAR) documents found.",
                            true
                        )}

                    {tabId === "boq" &&
                        renderGroupedSiteDocsTable(
                            boqDocsList,
                            "No Project BOQ documents found."
                        )}

                    {/* ── DPR TAB ── */}
                    {tabId === "dpr" && (
                        <div className="space-y-4">
                            <div className="flex flex-wrap items-center gap-3 bg-muted/30 p-3 rounded-lg border border-border">
                                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                                    Select Site:
                                </label>
                                <select
                                    value={dprSiteId}
                                    onChange={(e) =>
                                        handleDprSiteSelect(Number(e.target.value) || "")
                                    }
                                    className="w-full sm:w-72 rounded-lg border border-border bg-background px-3 py-1.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-[#e42b0c]/25 focus:border-[#e42b0c]"
                                >
                                    <option value="">-- Choose Site to View DPRs --</option>
                                    {sites.map((site) => (
                                        <option key={site.id} value={site.id}>
                                            {site.name}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            {!dprSiteId ? (
                                <div className="text-center py-10 bg-background/50 rounded-lg border border-dashed border-border text-muted-foreground text-sm">
                                    Select a project site above to inspect Daily Site Progress Reports.
                                </div>
                            ) : isLoadingDpr ? (
                                <div className="flex justify-center items-center py-12">
                                    <Loader2 className="h-7 w-7 animate-spin text-[#e42b0c]" />
                                </div>
                            ) : dprLists.length === 0 ? (
                                <div className="text-center py-10 bg-background/50 rounded-lg border border-dashed border-border text-muted-foreground text-sm">
                                    No daily progress reports found for this site.
                                </div>
                            ) : (
                                <div className="overflow-x-auto border border-border rounded-lg bg-card">
                                    <table className="w-full text-sm text-left">
                                        <thead className="bg-muted/50 dark:bg-secondary/50 text-xs uppercase text-muted-foreground border-b border-border">
                                            <tr>
                                                <th className="px-3 py-3 text-center">No.</th>
                                                <th className="px-3 py-3">Project Name</th>
                                                <th className="px-3 py-3">Site In-charge</th>
                                                <th className="px-3 py-3 text-center">Workers</th>
                                                <th className="px-3 py-3">Date</th>
                                                <th className="px-3 py-3">Hours</th>
                                                <th className="px-3 py-3 text-center">Details</th>
                                                <th className="px-3 py-3 text-center">Export</th>
                                                <th className="px-3 py-3 text-center">Action</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-border">
                                            {dprLists
                                                .filter((r) =>
                                                    matchesRecordSearch([
                                                        r.siteName,
                                                        r.siteInCharge,
                                                        r.date,
                                                    ])
                                                )
                                                .map((report, idx) => (
                                                    <tr
                                                        key={report.id}
                                                        className="hover:bg-muted/20 transition-colors"
                                                    >
                                                        <td className="px-3 py-3 text-center font-mono text-xs text-muted-foreground">
                                                            {idx + 1}
                                                        </td>
                                                        <td className="px-3 py-3 font-medium">
                                                            {report.siteName}
                                                        </td>
                                                        <td className="px-3 py-3">
                                                            {report.siteInCharge}
                                                        </td>
                                                        <td className="px-3 py-3 text-center font-semibold">
                                                            {report.totalWorkers}
                                                        </td>
                                                        <td className="px-3 py-3 whitespace-nowrap">
                                                            {new Date(
                                                                report.date
                                                            ).toLocaleDateString()}
                                                            <span className="block text-xs text-muted-foreground">
                                                                {new Date(
                                                                    report.date
                                                                ).toLocaleTimeString([], {
                                                                    hour: "2-digit",
                                                                    minute: "2-digit",
                                                                })}
                                                            </span>
                                                        </td>
                                                        <td className="px-3 py-3 text-xs text-muted-foreground whitespace-nowrap">
                                                            {report.siteOpeningTime} –{" "}
                                                            {report.siteClosingTime}
                                                        </td>
                                                        <td className="px-3 py-3">
                                                            <div className="flex flex-wrap justify-center gap-1.5">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setSelectedReportForDetails(
                                                                            report
                                                                        );
                                                                        setDprViewMode(
                                                                            "activities"
                                                                        );
                                                                    }}
                                                                    className="bg-secondary hover:bg-muted text-foreground border border-border px-2.5 py-1 rounded-lg text-xs font-medium transition-colors"
                                                                >
                                                                    Activities
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setSelectedReportForDetails(
                                                                            report
                                                                        );
                                                                        setDprViewMode("items");
                                                                    }}
                                                                    className="bg-secondary hover:bg-muted text-foreground border border-border px-2.5 py-1 rounded-lg text-xs font-medium transition-colors"
                                                                >
                                                                    Items
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setSelectedReportForDetails(
                                                                            report
                                                                        );
                                                                        setDprViewMode("employees");
                                                                    }}
                                                                    className="bg-secondary hover:bg-muted text-foreground border border-border px-2.5 py-1 rounded-lg text-xs font-medium transition-colors"
                                                                >
                                                                    Employees
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setSelectedReportForDetails(
                                                                            report
                                                                        );
                                                                        setDprViewMode(
                                                                            "attachments"
                                                                        );
                                                                    }}
                                                                    className="bg-secondary hover:bg-muted text-foreground border border-border px-2.5 py-1 rounded-lg text-xs font-medium transition-colors"
                                                                >
                                                                    Files
                                                                </button>
                                                            </div>
                                                        </td>
                                                        <td className="px-3 py-3 text-center">
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    dprService.downloadPdf(
                                                                        report.id
                                                                    )
                                                                }
                                                                className="bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors"
                                                            >
                                                                PDF
                                                            </button>
                                                        </td>
                                                        <td className="px-3 py-3 text-center">
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    setDprToDelete(report.id)
                                                                }
                                                                className="text-[#dc2626] hover:bg-[#dc2626]/10 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors"
                                                            >
                                                                Delete
                                                            </button>
                                                        </td>
                                                    </tr>
                                                ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    )}

                    {/* ── ITEM PROCUREMENT TAB ── */}
                    {tabId === "procurement" &&
                        (isLoadingProcurement ? (
                            <div className="flex justify-center py-12">
                                <Loader2 className="h-7 w-7 animate-spin text-[#e42b0c]" />
                            </div>
                        ) : procurementList.length === 0 ? (
                            <div className="text-center py-10 bg-background/50 rounded-lg border border-dashed border-border text-muted-foreground text-sm">
                                No item procurements found.
                            </div>
                        ) : (
                            <div className="overflow-x-auto border border-border rounded-lg bg-card">
                                <table className="w-full text-sm text-left">
                                    <thead className="bg-muted/50 dark:bg-secondary/50 text-xs uppercase text-muted-foreground border-b border-border">
                                        <tr>
                                            <th className="px-4 py-3 text-center w-16">No.</th>
                                            <th className="px-4 py-3">Site Name</th>
                                            <th className="px-4 py-3">Date</th>
                                            <th className="px-4 py-3">Prepared By</th>
                                            <th className="px-4 py-3 text-right">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border">
                                        {procurementList
                                            .filter((p) =>
                                                matchesRecordSearch([
                                                    p.siteName,
                                                    p.createdByUserName,
                                                    p.date,
                                                ])
                                            )
                                            .map((proc, idx) => (
                                                <tr
                                                    key={proc.id}
                                                    className="hover:bg-muted/20 transition-colors"
                                                >
                                                    <td className="px-4 py-3 text-center font-mono text-xs text-muted-foreground">
                                                        {idx + 1}
                                                    </td>
                                                    <td className="px-4 py-3 font-medium">
                                                        {proc.siteName}
                                                    </td>
                                                    <td className="px-4 py-3">
                                                        {new Date(proc.date).toLocaleDateString()}
                                                    </td>
                                                    <td className="px-4 py-3">
                                                        {proc.createdByUserName}
                                                    </td>
                                                    <td className="px-4 py-3 text-right">
                                                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setSelectedProcurement(proc);
                                                                    setShowProcurementDetails(true);
                                                                }}
                                                                className="bg-secondary hover:bg-muted text-foreground border border-border px-2.5 py-1 rounded-lg text-xs font-medium transition-colors"
                                                            >
                                                                View / Print
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    itemProcurementService.downloadPdf(
                                                                        proc.id
                                                                    )
                                                                }
                                                                className="bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors"
                                                            >
                                                                PDF
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    fetchSites();
                                                                    setSelectedProcurement(proc);
                                                                    setShowProcurementModal(true);
                                                                }}
                                                                className="bg-secondary hover:bg-muted text-foreground border border-border px-2.5 py-1 rounded-lg text-xs font-medium transition-colors"
                                                            >
                                                                Edit
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    setProcurementToDelete(proc.id)
                                                                }
                                                                className="text-[#dc2626] hover:bg-[#dc2626]/10 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors"
                                                            >
                                                                Delete
                                                            </button>
                                                        </div>
                                                    </td>
                                                </tr>
                                            ))}
                                    </tbody>
                                </table>
                            </div>
                        ))}

                    {/* ── TECHNICAL HANDOVER TAB ── */}
                    {tabId === "handover" &&
                        (isLoadingHandover ? (
                            <div className="flex justify-center py-12">
                                <Loader2 className="h-7 w-7 animate-spin text-[#e42b0c]" />
                            </div>
                        ) : handoverList.length === 0 ? (
                            <div className="text-center py-10 text-muted-foreground bg-background/50 rounded-lg border border-dashed border-border text-sm">
                                No technical handovers found.
                            </div>
                        ) : (
                            <div className="overflow-x-auto border border-border rounded-lg">
                                <table className="w-full text-sm text-left">
                                    <thead className="text-xs text-muted-foreground uppercase bg-muted/50 dark:bg-secondary/50 border-b border-border">
                                        <tr>
                                            <th className="px-4 py-3 font-semibold">ID</th>
                                            <th className="px-4 py-3 font-semibold">Site</th>
                                            <th className="px-4 py-3 font-semibold">Customer</th>
                                            <th className="px-4 py-3 font-semibold">
                                                Secondary Customer
                                            </th>
                                            <th className="px-4 py-3 font-semibold">Date</th>
                                            <th className="px-4 py-3 font-semibold text-right">
                                                Actions
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border">
                                        {handoverList
                                            .filter((h) =>
                                                matchesRecordSearch([
                                                    `TH-${h.id}`,
                                                    h.siteName,
                                                    h.customerName,
                                                    h.secondaryCustomerName,
                                                ])
                                            )
                                            .map((h) => (
                                                <tr
                                                    key={h.id}
                                                    className="hover:bg-muted/20 transition-colors"
                                                >
                                                    <td className="px-4 py-3 font-mono font-semibold text-xs">
                                                        TH-{h.id}
                                                    </td>
                                                    <td className="px-4 py-3 font-medium">
                                                        {h.siteName}
                                                    </td>
                                                    <td className="px-4 py-3">
                                                        {h.customerName || "-"}
                                                    </td>
                                                    <td className="px-4 py-3">
                                                        {h.secondaryCustomerName || "-"}
                                                    </td>
                                                    <td className="px-4 py-3 text-xs text-muted-foreground">
                                                        {new Date(h.createdAt).toLocaleString()}
                                                    </td>
                                                    <td className="px-4 py-3">
                                                        <div className="flex justify-end gap-1.5">
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setSelectedHandover(h);
                                                                    setIsHandoverViewOnly(true);
                                                                    setShowHandoverModal(true);
                                                                }}
                                                                className="px-2.5 py-1 text-xs font-medium bg-secondary text-foreground border border-border rounded-lg hover:bg-muted transition-colors"
                                                            >
                                                                View
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setSelectedHandover(h);
                                                                    setIsHandoverViewOnly(false);
                                                                    setShowHandoverModal(true);
                                                                }}
                                                                className="px-2.5 py-1 text-xs font-medium bg-secondary text-foreground border border-border rounded-lg hover:bg-muted transition-colors"
                                                            >
                                                                Edit
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    setHandoverToDelete(h.id)
                                                                }
                                                                className="px-2.5 py-1 text-xs font-semibold text-[#dc2626] hover:bg-[#dc2626]/10 rounded-lg transition-colors"
                                                            >
                                                                Delete
                                                            </button>
                                                        </div>
                                                    </td>
                                                </tr>
                                            ))}
                                    </tbody>
                                </table>
                            </div>
                        ))}

                    {/* ── PROJECT TOOL SITE (MATERIAL RECEIVING) TAB ── */}
                    {tabId === "material" && (
                        <div className="space-y-4">
                            <div className="flex flex-wrap items-center gap-3 bg-muted/30 p-3 rounded-lg border border-border">
                                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                                    Select Site:
                                </label>
                                <select
                                    value={materialSiteId}
                                    onChange={(e) =>
                                        handleMaterialSiteSelect(
                                            e.target.value === "" ? "" : Number(e.target.value)
                                        )
                                    }
                                    className="w-full sm:w-72 rounded-lg border border-border bg-background px-3 py-1.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-[#e42b0c]/25 focus:border-[#e42b0c]"
                                >
                                    <option value="">
                                        -- Choose Site to View Project Tool Lists --
                                    </option>
                                    {sites.map((site) => (
                                        <option key={site.id} value={site.id}>
                                            {site.name}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            {!materialSiteId ? (
                                <div className="text-center p-10 text-muted-foreground bg-background/50 border border-dashed border-border rounded-lg text-sm">
                                    Select a site above to view Project Tool Site / Material Receiving forms.
                                </div>
                            ) : isLoadingMaterialReceiving ? (
                                <div className="flex justify-center p-10">
                                    <Loader2 className="h-7 w-7 animate-spin text-[#e42b0c]" />
                                </div>
                            ) : materialReceivingLists.length > 0 ? (
                                <div className="space-y-4">
                                    {materialReceivingLists.map((list) => (
                                        <div
                                            key={list.id}
                                            className="bg-card border border-border rounded-lg overflow-hidden shadow-xs"
                                        >
                                            <div className="bg-muted/50 px-4 py-2.5 border-b border-border flex flex-wrap justify-between items-center gap-2">
                                                <div>
                                                    <span className="font-bold text-sm">
                                                        Form #{list.id}
                                                    </span>
                                                    <span className="text-xs text-muted-foreground ml-2">
                                                        Created by:{" "}
                                                        {list.createdByUserName || "System"}
                                                    </span>
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    <span className="text-xs text-muted-foreground mr-2">
                                                        {new Date(
                                                            list.createdAt
                                                        ).toLocaleDateString()}
                                                    </span>
                                                    <button
                                                        type="button"
                                                        className="bg-secondary hover:bg-muted text-foreground border border-border px-2.5 py-1 rounded-lg text-xs font-medium transition-colors"
                                                        onClick={() =>
                                                            window.dispatchEvent(
                                                                new CustomEvent(
                                                                    "OPEN_MATERIAL_RECEIVING_MODAL",
                                                                    { detail: list }
                                                                )
                                                            )
                                                        }
                                                    >
                                                        Edit
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="text-[#dc2626] hover:bg-[#dc2626]/10 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors"
                                                        onClick={() => {
                                                            setConfirmAction({
                                                                title: "Delete Form",
                                                                message:
                                                                    "Are you sure you want to delete this form?",
                                                                onConfirm: async () => {
                                                                    try {
                                                                        await materialReceivingService.deleteForm(
                                                                            list.id
                                                                        );
                                                                        toast.success(
                                                                            "Form deleted successfully"
                                                                        );
                                                                        if (materialSiteId)
                                                                            fetchMaterialReceivingLists(
                                                                                Number(
                                                                                    materialSiteId
                                                                                )
                                                                            );
                                                                    } catch {
                                                                        toast.error(
                                                                            "Failed to delete form"
                                                                        );
                                                                    }
                                                                },
                                                            });
                                                            setIsConfirmModalOpen(true);
                                                        }}
                                                    >
                                                        Delete
                                                    </button>
                                                </div>
                                            </div>
                                            <div className="overflow-x-auto">
                                                <table className="w-full text-sm text-left">
                                                    <thead className="bg-muted/25 text-xs uppercase text-muted-foreground border-b border-border">
                                                        <tr>
                                                            <th className="px-4 py-2.5 font-semibold w-16">
                                                                No.
                                                            </th>
                                                            <th className="px-4 py-2.5 font-semibold">
                                                                Items
                                                            </th>
                                                            <th className="px-4 py-2.5 font-semibold">
                                                                Delivered
                                                            </th>
                                                            <th className="px-4 py-2.5 font-semibold">
                                                                Received
                                                            </th>
                                                            <th className="px-4 py-2.5 font-semibold">
                                                                Remarks
                                                            </th>
                                                        </tr>
                                                    </thead>
                                                    <tbody className="divide-y divide-border">
                                                        {list.items.map((item, idx) => (
                                                            <tr
                                                                key={idx}
                                                                className="hover:bg-muted/15 transition-colors"
                                                            >
                                                                <td className="px-4 py-2.5 text-muted-foreground font-mono text-xs">
                                                                    {idx + 1}
                                                                </td>
                                                                <td className="px-4 py-2.5 font-medium">
                                                                    {item.itemName}
                                                                </td>
                                                                <td className="px-4 py-2.5">
                                                                    {item.locationValue || "-"}
                                                                </td>
                                                                <td className="px-4 py-2.5">
                                                                    {item.received || "-"}
                                                                </td>
                                                                <td className="px-4 py-2.5 text-muted-foreground">
                                                                    {item.remarks || "-"}
                                                                </td>
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                </table>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <div className="text-center p-10 text-muted-foreground bg-background/50 border border-dashed border-border rounded-lg text-sm">
                                    No project tool site lists found for this site.
                                </div>
                            )}
                        </div>
                    )}

                    {/* ── TOOLS LIST (CITY) TAB ── */}
                    {tabId === "tools" && (
                        <div className="space-y-4">
                            <div className="flex flex-wrap items-center gap-2 bg-muted/30 p-3 rounded-lg border border-border">
                                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mr-1">
                                    City Hub:
                                </span>
                                {cityOptions.map((loc) => (
                                    <button
                                        key={loc}
                                        type="button"
                                        onClick={() => handleLocationSelect(loc)}
                                        className={`px-3 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                                            selectedLocation === loc
                                                ? "bg-[#e42b0c] text-white border-[#e42b0c]"
                                                : "bg-card text-muted-foreground border-border hover:text-foreground"
                                        }`}
                                    >
                                        {loc}
                                    </button>
                                ))}
                                <input
                                    type="text"
                                    list="project-docs-city-options"
                                    value={customCity}
                                    onChange={(e) => setCustomCity(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter") {
                                            e.preventDefault();
                                            handleCustomCityGo();
                                        }
                                    }}
                                    placeholder="Other city..."
                                    className="px-3 py-1 rounded-lg text-xs border border-border bg-background w-36 focus:outline-none focus:ring-2 focus:ring-primary/50"
                                />
                                <datalist id="project-docs-city-options">
                                    {cityOptions.map((c) => (
                                        <option key={c} value={c} />
                                    ))}
                                </datalist>
                                <button
                                    type="button"
                                    onClick={handleCustomCityGo}
                                    disabled={!customCity.trim()}
                                    className="px-3 py-1 rounded-lg text-xs font-semibold border border-border bg-card text-muted-foreground hover:text-foreground disabled:opacity-50 transition-colors"
                                >
                                    Go
                                </button>
                            </div>

                            {isLoadingTools ? (
                                <div className="flex justify-center p-10">
                                    <Loader2 className="h-7 w-7 animate-spin text-[#e42b0c]" />
                                </div>
                            ) : toolsLists.length > 0 ? (
                                <div className="space-y-4">
                                    {toolsLists.map((list) => (
                                        <div
                                            key={list.id}
                                            className="bg-card border border-border rounded-lg overflow-hidden shadow-xs"
                                        >
                                            <div className="bg-muted/50 px-4 py-2.5 border-b border-border flex flex-wrap justify-between items-center gap-2">
                                                <div>
                                                    <span className="font-bold text-sm">
                                                        {selectedLocation} · List #{list.id}
                                                    </span>
                                                    <span className="text-xs text-muted-foreground ml-2">
                                                        Created by:{" "}
                                                        {list.createdByUserName || "System"}
                                                    </span>
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    <span className="text-xs text-muted-foreground mr-2">
                                                        {new Date(
                                                            list.createdAt
                                                        ).toLocaleDateString()}
                                                    </span>
                                                    <button
                                                        type="button"
                                                        className="bg-secondary hover:bg-muted text-foreground border border-border px-2.5 py-1 rounded-lg text-xs font-medium transition-colors"
                                                        onClick={() =>
                                                            window.dispatchEvent(
                                                                new CustomEvent(
                                                                    "OPEN_MATERIAL_RECEIVING_MODAL",
                                                                    { detail: list }
                                                                )
                                                            )
                                                        }
                                                    >
                                                        Edit
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="text-[#dc2626] hover:bg-[#dc2626]/10 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors"
                                                        onClick={() => {
                                                            setConfirmAction({
                                                                title: "Delete List",
                                                                message:
                                                                    "Are you sure you want to delete this list?",
                                                                onConfirm: async () => {
                                                                    try {
                                                                        await materialReceivingService.deleteForm(
                                                                            list.id
                                                                        );
                                                                        toast.success(
                                                                            "List deleted successfully"
                                                                        );
                                                                        handleLocationSelect(
                                                                            selectedLocation
                                                                        );
                                                                    } catch {
                                                                        toast.error(
                                                                            "Failed to delete list"
                                                                        );
                                                                    }
                                                                },
                                                            });
                                                            setIsConfirmModalOpen(true);
                                                        }}
                                                    >
                                                        Delete
                                                    </button>
                                                </div>
                                            </div>
                                            <div className="overflow-x-auto">
                                                <table className="w-full text-sm text-left">
                                                    <thead className="bg-muted/25 text-xs uppercase text-muted-foreground border-b border-border">
                                                        <tr>
                                                            <th className="px-4 py-2 font-semibold">
                                                                Item Name
                                                            </th>
                                                            <th className="px-4 py-2 font-semibold">
                                                                Received
                                                            </th>
                                                            <th className="px-4 py-2 font-semibold">
                                                                Remarks
                                                            </th>
                                                        </tr>
                                                    </thead>
                                                    <tbody className="divide-y divide-border">
                                                        {list.items.map((item, idx) => (
                                                            <tr
                                                                key={idx}
                                                                className="hover:bg-muted/15 transition-colors"
                                                            >
                                                                <td className="px-4 py-2 font-medium">
                                                                    {item.itemName}
                                                                </td>
                                                                <td className="px-4 py-2">
                                                                    {item.received || "-"}
                                                                </td>
                                                                <td className="px-4 py-2 text-muted-foreground">
                                                                    {item.remarks || "-"}
                                                                </td>
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                </table>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <div className="text-center p-10 text-muted-foreground bg-background/50 border border-dashed border-border rounded-lg text-sm">
                                    No tools lists found for {selectedLocation}.
                                </div>
                            )}
                        </div>
                    )}

                    {/* ── SPOT CHECK SITE TAB ── */}
                    {tabId === "spot-check" &&
                        (isLoadingSpotCheckSite ? (
                            <div className="flex justify-center p-10">
                                <Loader2 className="h-7 w-7 animate-spin text-[#e42b0c]" />
                            </div>
                        ) : spotCheckSiteList.length > 0 ? (
                            <div className="overflow-x-auto border border-border rounded-lg">
                                <table className="w-full text-sm text-left">
                                    <thead className="text-xs text-muted-foreground uppercase bg-muted/50 dark:bg-secondary/50 border-b border-border">
                                        <tr>
                                            <th className="px-4 py-3 font-semibold w-20">ID</th>
                                            <th className="px-4 py-3 font-semibold">Site</th>
                                            <th className="px-4 py-3 font-semibold">Date Time</th>
                                            <th className="px-4 py-3 font-semibold text-right">
                                                Action
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border">
                                        {spotCheckSiteList
                                            .filter((sc) =>
                                                matchesRecordSearch([sc.id, sc.siteName])
                                            )
                                            .map((spotCheck) => (
                                                <tr
                                                    key={spotCheck.id}
                                                    className="hover:bg-muted/20 transition-colors"
                                                >
                                                    <td className="px-4 py-3 font-mono text-xs">
                                                        #{spotCheck.id}
                                                    </td>
                                                    <td className="px-4 py-3 font-medium">
                                                        {spotCheck.siteName}
                                                    </td>
                                                    <td className="px-4 py-3 text-xs text-muted-foreground">
                                                        {new Date(
                                                            spotCheck.createdAt
                                                        ).toLocaleString()}
                                                    </td>
                                                    <td className="px-4 py-3 text-right">
                                                        <div className="flex items-center justify-end gap-1.5">
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setSelectedSpotCheckSite(
                                                                        spotCheck
                                                                    );
                                                                    setIsSpotCheckSiteViewOnly(
                                                                        true
                                                                    );
                                                                    setShowSpotCheckSiteModal(true);
                                                                }}
                                                                className="p-1.5 text-blue-600 dark:text-blue-400 hover:bg-blue-500/10 rounded-lg transition-colors"
                                                                title="View"
                                                            >
                                                                <Eye className="h-4 w-4" />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setConfirmAction({
                                                                        title: "Delete Spot Check Site",
                                                                        message:
                                                                            "Are you sure you want to delete this project spot check site?",
                                                                        onConfirm: () =>
                                                                            confirmDeleteSpotCheckSite(
                                                                                spotCheck.id
                                                                            ),
                                                                    });
                                                                    setIsConfirmModalOpen(true);
                                                                }}
                                                                className="p-1.5 text-[#dc2626] hover:bg-[#dc2626]/10 rounded-lg transition-colors"
                                                                title="Delete"
                                                            >
                                                                <Trash2 className="h-4 w-4" />
                                                            </button>
                                                        </div>
                                                    </td>
                                                </tr>
                                            ))}
                                    </tbody>
                                </table>
                            </div>
                        ) : (
                            <div className="text-center py-10 text-muted-foreground bg-background/50 border border-dashed border-border rounded-lg text-sm">
                                No spot checks found.
                            </div>
                        ))}

                    {/* ── INCIDENT RECORDS TAB (?tab=incidents) ── */}
                    {tabId === "incidents" &&
                        (isLoadingIncidentRecord ? (
                            <div className="flex justify-center p-10">
                                <Loader2 className="h-7 w-7 animate-spin text-[#e42b0c]" />
                            </div>
                        ) : incidentRecordList.length > 0 ? (
                            <div className="overflow-x-auto bg-card rounded-lg border border-border">
                                <table className="w-full text-sm text-left">
                                    <thead className="bg-muted/50 dark:bg-secondary/50 text-xs uppercase text-muted-foreground border-b border-border">
                                        <tr>
                                            <th className="px-4 py-3 font-semibold w-16">ID</th>
                                            <th className="px-4 py-3 font-semibold">Site</th>
                                            <th className="px-4 py-3 font-semibold">Doc</th>
                                            <th className="px-4 py-3 font-semibold">Issue</th>
                                            <th className="px-4 py-3 font-semibold">Issue Date</th>
                                            <th className="px-4 py-3 font-semibold text-right">
                                                Action
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border">
                                        {incidentRecordList
                                            .filter((rec) =>
                                                matchesRecordSearch([
                                                    rec.id,
                                                    rec.siteName,
                                                    rec.doc,
                                                    rec.issue,
                                                ])
                                            )
                                            .map((record) => (
                                                <tr
                                                    key={record.id}
                                                    className="hover:bg-muted/20 transition-colors"
                                                >
                                                    <td className="px-4 py-3 font-mono text-xs">
                                                        #{record.id}
                                                    </td>
                                                    <td className="px-4 py-3 font-medium">
                                                        {record.siteName}
                                                    </td>
                                                    <td className="px-4 py-3">{record.doc}</td>
                                                    <td className="px-4 py-3">{record.issue}</td>
                                                    <td className="px-4 py-3 whitespace-nowrap text-xs text-muted-foreground">
                                                        {new Date(
                                                            record.issueDate
                                                        ).toLocaleDateString()}
                                                    </td>
                                                    <td className="px-4 py-3 text-right">
                                                        <div className="flex justify-end gap-1.5">
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    handleOpenIncidentRecord(
                                                                        record,
                                                                        true
                                                                    )
                                                                }
                                                                className="p-1.5 rounded-lg text-blue-600 dark:text-blue-400 hover:bg-blue-500/10 transition-colors"
                                                                title="View"
                                                            >
                                                                <Eye className="h-4 w-4" />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    handleOpenIncidentRecord(
                                                                        record,
                                                                        false
                                                                    )
                                                                }
                                                                className="p-1.5 rounded-lg text-foreground hover:bg-secondary transition-colors"
                                                                title="Edit"
                                                            >
                                                                <Wrench className="h-4 w-4" />
                                                            </button>
                                                        </div>
                                                    </td>
                                                </tr>
                                            ))}
                                    </tbody>
                                </table>
                            </div>
                        ) : (
                            <div className="text-center p-10 text-muted-foreground bg-background/50 border border-dashed border-border rounded-lg text-sm">
                                No Incident Records found.
                            </div>
                        ))}

                    {/* ── MINUTES OF MEETING (CLOSURE) TAB ── */}
                    {tabId === "mom" &&
                        (isLoadingMom ? (
                            <div className="flex justify-center p-10">
                                <Loader2 className="h-7 w-7 animate-spin text-[#e42b0c]" />
                            </div>
                        ) : momMeetings.length > 0 ? (
                            <div className="overflow-x-auto bg-card rounded-lg border border-border">
                                <table className="w-full text-sm text-left">
                                    <thead className="bg-muted/50 dark:bg-secondary/50 text-xs uppercase text-muted-foreground border-b border-border">
                                        <tr>
                                            <th className="px-4 py-3 font-semibold text-center w-14">
                                                No.
                                            </th>
                                            <th className="px-4 py-3 font-semibold">
                                                Meeting Title
                                            </th>
                                            <th className="px-4 py-3 font-semibold">Date</th>
                                            <th className="px-4 py-3 font-semibold">Time</th>
                                            <th className="px-4 py-3 font-semibold">Organizer</th>
                                            <th className="px-4 py-3 font-semibold text-center">
                                                Present / Absent / Total
                                            </th>
                                            <th className="px-4 py-3 font-semibold text-right">
                                                Action
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border">
                                        {momMeetings
                                            .filter((m) =>
                                                matchesRecordSearch([m.meetingTitle, m.organizer])
                                            )
                                            .map((m, idx) => {
                                                const present = m.attendees.filter(
                                                    (a) =>
                                                        a.employeeStatus?.toLowerCase() ===
                                                        "present"
                                                ).length;
                                                const absent = m.attendees.filter(
                                                    (a) =>
                                                        a.employeeStatus?.toLowerCase() === "absent"
                                                ).length;
                                                const total = m.attendees.length;

                                                return (
                                                    <tr
                                                        key={m.id}
                                                        className="hover:bg-muted/20 transition-colors"
                                                    >
                                                        <td className="px-4 py-3 text-center font-mono text-xs text-muted-foreground">
                                                            {idx + 1}
                                                        </td>
                                                        <td className="px-4 py-3 font-medium">
                                                            {m.meetingTitle}
                                                        </td>
                                                        <td className="px-4 py-3 whitespace-nowrap">
                                                            {new Date(
                                                                m.meetingDate
                                                            ).toLocaleDateString()}
                                                        </td>
                                                        <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">
                                                            {m.timeFrom} – {m.timeTo}
                                                        </td>
                                                        <td className="px-4 py-3">{m.organizer}</td>
                                                        <td className="px-4 py-3 text-center text-xs font-semibold tabular-nums">
                                                            <span className="text-emerald-600 dark:text-emerald-400">
                                                                {present}P
                                                            </span>{" "}
                                                            /{" "}
                                                            <span className="text-[#dc2626]">
                                                                {absent}A
                                                            </span>{" "}
                                                            / <span>{total}</span>
                                                        </td>
                                                        <td className="px-4 py-3 text-right">
                                                            <div className="flex justify-end gap-1.5">
                                                                <button
                                                                    type="button"
                                                                    className="px-2.5 py-1 rounded-lg text-xs font-medium bg-secondary text-foreground border border-border hover:bg-muted"
                                                                    onClick={() => handleViewMom(m)}
                                                                >
                                                                    View
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    className="px-2.5 py-1 rounded-lg text-xs font-medium bg-secondary text-foreground border border-border hover:bg-muted"
                                                                    onClick={() => handleEditMom(m)}
                                                                >
                                                                    Edit
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    className="px-2.5 py-1 rounded-lg text-xs font-semibold text-[#dc2626] hover:bg-[#dc2626]/10"
                                                                    onClick={() =>
                                                                        setMomToDelete(m.id)
                                                                    }
                                                                >
                                                                    Delete
                                                                </button>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                    </tbody>
                                </table>
                            </div>
                        ) : (
                            <div className="text-center p-10 text-muted-foreground bg-background/50 border border-dashed border-border rounded-lg text-sm">
                                No meetings found.
                            </div>
                        ))}

                    {/* ── MOM EXECUTION TAB ── */}
                    {tabId === "mom-exec" &&
                        (isLoadingMomExecution ? (
                            <div className="flex justify-center p-10">
                                <Loader2 className="h-7 w-7 animate-spin text-[#e42b0c]" />
                            </div>
                        ) : momExecutionMeetings.length > 0 ? (
                            <div className="overflow-x-auto bg-card rounded-lg border border-border">
                                <table className="w-full text-sm text-left">
                                    <thead className="bg-muted/50 dark:bg-secondary/50 text-xs uppercase text-muted-foreground border-b border-border">
                                        <tr>
                                            <th className="px-4 py-3 font-semibold text-center w-14">
                                                No.
                                            </th>
                                            <th className="px-4 py-3 font-semibold">
                                                Meeting Title
                                            </th>
                                            <th className="px-4 py-3 font-semibold">Date</th>
                                            <th className="px-4 py-3 font-semibold">Time</th>
                                            <th className="px-4 py-3 font-semibold">Organizer</th>
                                            <th className="px-4 py-3 font-semibold text-center">
                                                Present / Absent / Total
                                            </th>
                                            <th className="px-4 py-3 font-semibold text-right">
                                                Action
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border">
                                        {momExecutionMeetings
                                            .filter((m) =>
                                                matchesRecordSearch([m.meetingTitle, m.organizer])
                                            )
                                            .map((m, idx) => {
                                                const present = m.attendees.filter(
                                                    (a) =>
                                                        a.employeeStatus?.toLowerCase() ===
                                                        "present"
                                                ).length;
                                                const absent = m.attendees.filter(
                                                    (a) =>
                                                        a.employeeStatus?.toLowerCase() === "absent"
                                                ).length;
                                                const total = m.attendees.length;

                                                return (
                                                    <tr
                                                        key={m.id}
                                                        className="hover:bg-muted/20 transition-colors"
                                                    >
                                                        <td className="px-4 py-3 text-center font-mono text-xs text-muted-foreground">
                                                            {idx + 1}
                                                        </td>
                                                        <td className="px-4 py-3 font-medium">
                                                            {m.meetingTitle}
                                                        </td>
                                                        <td className="px-4 py-3 whitespace-nowrap">
                                                            {new Date(
                                                                m.meetingDate
                                                            ).toLocaleDateString()}
                                                        </td>
                                                        <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">
                                                            {m.timeFrom} – {m.timeTo}
                                                        </td>
                                                        <td className="px-4 py-3">{m.organizer}</td>
                                                        <td className="px-4 py-3 text-center text-xs font-semibold tabular-nums">
                                                            <span className="text-emerald-600 dark:text-emerald-400">
                                                                {present}P
                                                            </span>{" "}
                                                            /{" "}
                                                            <span className="text-[#dc2626]">
                                                                {absent}A
                                                            </span>{" "}
                                                            / <span>{total}</span>
                                                        </td>
                                                        <td className="px-4 py-3 text-right">
                                                            <div className="flex justify-end gap-1.5">
                                                                <button
                                                                    type="button"
                                                                    className="px-2.5 py-1 rounded-lg text-xs font-medium bg-secondary text-foreground border border-border hover:bg-muted"
                                                                    onClick={() =>
                                                                        handleViewMomExecution(m)
                                                                    }
                                                                >
                                                                    View
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    className="px-2.5 py-1 rounded-lg text-xs font-medium bg-secondary text-foreground border border-border hover:bg-muted"
                                                                    onClick={() =>
                                                                        handleEditMomExecution(m)
                                                                    }
                                                                >
                                                                    Edit
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    className="px-2.5 py-1 rounded-lg text-xs font-semibold text-[#dc2626] hover:bg-[#dc2626]/10"
                                                                    onClick={() =>
                                                                        setMomExecutionToDelete(
                                                                            m.id
                                                                        )
                                                                    }
                                                                >
                                                                    Delete
                                                                </button>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                    </tbody>
                                </table>
                            </div>
                        ) : (
                            <div className="text-center p-10 text-muted-foreground bg-background/50 border border-dashed border-border rounded-lg text-sm">
                                No execution meetings found.
                            </div>
                        ))}

                    {/* ── TOOL BOX TALK TAB ── */}
                    {tabId === "toolbox" &&
                        (isLoadingToolBoxTalk ? (
                            <div className="flex justify-center p-10">
                                <Loader2 className="h-7 w-7 animate-spin text-[#e42b0c]" />
                            </div>
                        ) : toolBoxTalkList.length > 0 ? (
                            <div className="overflow-x-auto bg-card rounded-lg border border-border">
                                <table className="w-full text-sm text-left">
                                    <thead className="bg-muted/50 dark:bg-secondary/50 text-xs uppercase text-muted-foreground border-b border-border">
                                        <tr>
                                            <th className="px-4 py-3 font-semibold w-24">
                                                Emp No.
                                            </th>
                                            <th className="px-4 py-3 font-semibold w-36">
                                                TBT Form No
                                            </th>
                                            <th className="px-4 py-3 font-semibold">Name</th>
                                            <th className="px-4 py-3 font-semibold w-44">Status</th>
                                            <th className="px-4 py-3 font-semibold w-24 text-center">
                                                Action
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border">
                                        {toolBoxTalkList.flatMap((tbt) =>
                                            tbt.attendees
                                                .filter((a) =>
                                                    matchesRecordSearch([
                                                        a.id,
                                                        tbt.formNo,
                                                        a.employeeName,
                                                        a.status,
                                                    ])
                                                )
                                                .map((attendee) => (
                                                    <tr
                                                        key={attendee.id}
                                                        className="hover:bg-muted/20"
                                                    >
                                                        <td className="px-4 py-2.5 font-mono text-xs text-foreground">
                                                            {attendee.id}
                                                        </td>
                                                        <td className="px-4 py-2.5 font-semibold text-[#e42b0c]">
                                                            {tbt.formNo}
                                                        </td>
                                                        <td className="px-4 py-2.5">
                                                            <input
                                                                type="text"
                                                                defaultValue={attendee.employeeName}
                                                                onBlur={(e) => {
                                                                    if (
                                                                        e.target.value !==
                                                                        attendee.employeeName
                                                                    ) {
                                                                        handleUpdateAttendeeStatus(
                                                                            attendee.id,
                                                                            e.target.value,
                                                                            attendee.status
                                                                        );
                                                                    }
                                                                }}
                                                                className="w-full bg-transparent outline-none focus:ring-2 focus:ring-[#e42b0c]/25 border border-transparent focus:border-[#e42b0c] rounded-lg px-2 py-1"
                                                            />
                                                        </td>
                                                        <td className="px-4 py-2.5">
                                                            <select
                                                                value={attendee.status}
                                                                onChange={(e) =>
                                                                    handleUpdateAttendeeStatus(
                                                                        attendee.id,
                                                                        attendee.employeeName,
                                                                        e.target.value
                                                                    )
                                                                }
                                                                className="w-full border border-border rounded-lg px-3 py-1.5 text-xs focus:ring-2 focus:ring-[#e42b0c]/25 outline-none bg-background"
                                                            >
                                                                <option value="Present">
                                                                    Present
                                                                </option>
                                                                <option value="Absent">
                                                                    Absent
                                                                </option>
                                                            </select>
                                                        </td>
                                                        <td className="px-4 py-2.5">
                                                            <div className="flex justify-center gap-1.5">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setToolBoxTalkEditId(
                                                                            tbt.id
                                                                        );
                                                                        setShowToolBoxTalkModal(
                                                                            true
                                                                        );
                                                                    }}
                                                                    className="p-1.5 bg-secondary text-foreground rounded-lg hover:bg-muted transition-colors"
                                                                    title="Edit TBT Form"
                                                                >
                                                                    <Wrench className="h-4 w-4" />
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setConfirmAction({
                                                                            title: "Remove Attendee",
                                                                            message:
                                                                                "Are you sure you want to remove this attendee?",
                                                                            onConfirm: () =>
                                                                                confirmDeleteAttendee(
                                                                                    attendee.id
                                                                                ),
                                                                        });
                                                                        setIsConfirmModalOpen(true);
                                                                    }}
                                                                    className="p-1.5 text-[#dc2626] hover:bg-[#dc2626]/10 rounded-lg transition-colors"
                                                                    title="Delete Attendee"
                                                                >
                                                                    <Trash2 className="h-4 w-4" />
                                                                </button>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                ))
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        ) : (
                            <div className="text-center p-10 text-muted-foreground border border-dashed border-border rounded-lg bg-background/50 text-sm">
                                No Tool Box Talk records found.
                            </div>
                        ))}

                    {/* ── TRAINING DETAILS TAB ── */}
                    {tabId === "training" &&
                        (isLoadingTrainingDetail ? (
                            <div className="flex justify-center p-10">
                                <Loader2 className="h-7 w-7 animate-spin text-[#e42b0c]" />
                            </div>
                        ) : trainingDetailList.length > 0 ? (
                            <div className="overflow-x-auto bg-card rounded-lg border border-border">
                                <table className="w-full text-sm text-left">
                                    <thead className="bg-muted/50 dark:bg-secondary/50 text-xs uppercase text-muted-foreground border-b border-border">
                                        <tr>
                                            <th className="px-4 py-3 font-semibold w-24">Emp Id</th>
                                            <th className="px-4 py-3 font-semibold">
                                                Participant Name
                                            </th>
                                            <th className="px-4 py-3 font-semibold">Location</th>
                                            <th className="px-4 py-3 font-semibold">
                                                Training Type
                                            </th>
                                            <th className="px-4 py-3 font-semibold w-44">Status</th>
                                            <th className="px-4 py-3 font-semibold w-24 text-center">
                                                Action
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border">
                                        {trainingDetailList.flatMap((td) =>
                                            td.participants
                                                .filter((p) =>
                                                    matchesRecordSearch([
                                                        p.employeeId,
                                                        p.participantName,
                                                        td.location,
                                                        td.trainingType,
                                                    ])
                                                )
                                                .map((participant) => (
                                                    <tr
                                                        key={participant.id}
                                                        className="hover:bg-muted/20"
                                                    >
                                                        <td className="px-4 py-2.5 font-mono text-xs text-foreground">
                                                            {participant.employeeId}
                                                        </td>
                                                        <td className="px-4 py-2.5">
                                                            <input
                                                                type="text"
                                                                defaultValue={
                                                                    participant.participantName
                                                                }
                                                                onBlur={(e) => {
                                                                    if (
                                                                        e.target.value !==
                                                                        participant.participantName
                                                                    ) {
                                                                        handleUpdateParticipantStatus(
                                                                            participant.id,
                                                                            e.target.value,
                                                                            participant.employeeStatus
                                                                        );
                                                                    }
                                                                }}
                                                                className="w-full bg-transparent outline-none focus:ring-2 focus:ring-[#e42b0c]/25 border border-transparent focus:border-[#e42b0c] rounded-lg px-2 py-1"
                                                            />
                                                        </td>
                                                        <td className="px-4 py-2.5">
                                                            {td.location}
                                                        </td>
                                                        <td className="px-4 py-2.5">
                                                            {td.trainingType}
                                                        </td>
                                                        <td className="px-4 py-2.5">
                                                            <select
                                                                value={participant.employeeStatus}
                                                                onChange={(e) =>
                                                                    handleUpdateParticipantStatus(
                                                                        participant.id,
                                                                        participant.participantName,
                                                                        e.target.value
                                                                    )
                                                                }
                                                                className="w-full border border-border rounded-lg px-3 py-1.5 text-xs focus:ring-2 focus:ring-[#e42b0c]/25 outline-none bg-background"
                                                            >
                                                                <option value="Present">
                                                                    Present
                                                                </option>
                                                                <option value="Absent">
                                                                    Absent
                                                                </option>
                                                                <option value="Excused">
                                                                    Excused
                                                                </option>
                                                            </select>
                                                        </td>
                                                        <td className="px-4 py-2.5">
                                                            <div className="flex justify-center gap-1.5">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setTrainingDetailEditId(
                                                                            td.id
                                                                        );
                                                                        setShowTrainingDetailModal(
                                                                            true
                                                                        );
                                                                    }}
                                                                    className="p-1.5 bg-secondary text-foreground rounded-lg hover:bg-muted transition-colors"
                                                                    title="Edit Training Detail Form"
                                                                >
                                                                    <Wrench className="h-4 w-4" />
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setConfirmAction({
                                                                            title: "Remove Participant",
                                                                            message:
                                                                                "Are you sure you want to remove this participant?",
                                                                            onConfirm: () =>
                                                                                confirmDeleteParticipant(
                                                                                    participant.id
                                                                                ),
                                                                        });
                                                                        setIsConfirmModalOpen(true);
                                                                    }}
                                                                    className="p-1.5 text-[#dc2626] hover:bg-[#dc2626]/10 rounded-lg transition-colors"
                                                                    title="Delete Participant"
                                                                >
                                                                    <Trash2 className="h-4 w-4" />
                                                                </button>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                ))
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        ) : (
                            <div className="text-center p-10 text-muted-foreground border border-dashed border-border rounded-lg bg-background/50 text-sm">
                                No training details found.
                            </div>
                        ))}
                </div>
            </div>
        );
    };

    return (
        <div className="max-w-[1440px] mx-auto space-y-5 pb-16">
            {/* ═════════════════════════════════════════════════════════════
                ORDERFUL DOCUMENT COMMAND HEADER & CATEGORY SELECTOR DECK
               ═════════════════════════════════════════════════════════════ */}
            <div className="bg-card border border-border rounded-lg p-5 shadow-xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <div className="flex items-center gap-2">
                            <h1 className="text-2xl font-bold tracking-tight text-foreground">
                                Project Documents
                            </h1>
                            <span className="px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider rounded-lg border border-border bg-muted/60 text-muted-foreground">
                                {categories.length} Modules
                            </span>
                        </div>
                        <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
                            Select any document module below to inspect records or create new forms without scrolling.
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <div className="relative">
                            <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                                type="text"
                                value={categoryQuery}
                                onChange={(e) => setCategoryQuery(e.target.value)}
                                placeholder="Quick find document type..."
                                className="bg-background border border-border rounded-lg pl-8 pr-3 py-1.5 text-xs text-foreground w-48 sm:w-56 focus:outline-none focus:ring-2 focus:ring-[#e42b0c]/25 focus:border-[#e42b0c]"
                            />
                        </div>

                        <button
                            type="button"
                            onClick={() => setShowAllSections((prev) => !prev)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                                showAllSections
                                    ? "bg-foreground text-background border-foreground"
                                    : "bg-background text-muted-foreground border-border hover:text-foreground"
                            }`}
                        >
                            {showAllSections ? "Focused Tab Mode" : "Show All"}
                        </button>

                        <button
                            type="button"
                            onClick={() => {
                                fetchSiteDocuments();
                                fetchProcurements();
                                fetchHandovers();
                                fetchSpotCheckSites();
                                fetchMomMeetings();
                                fetchMomExecutionMeetings();
                                fetchIncidentRecords();
                                fetchToolBoxTalks();
                                fetchTrainingDetails();
                                if (selectedLocation) fetchToolsLists(selectedLocation);
                                if (dprSiteId) fetchDprLists(Number(dprSiteId));
                                if (materialSiteId)
                                    fetchMaterialReceivingLists(Number(materialSiteId));
                                toast.success("Document lists refreshed");
                            }}
                            title="Refresh active counts & records"
                            className="p-1.5 rounded-lg border border-border bg-background hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
                        >
                            <RefreshCw className="w-4 h-4" />
                        </button>
                    </div>
                </div>

                {/* Domain Filter Strip */}
                <div className="flex items-center gap-1.5 overflow-x-auto custom-scrollbar pb-0.5">
                    {(
                        [
                            { id: "all", label: "All Categories" },
                            { id: "operations", label: "Site Operations & Logistics" },
                            { id: "engineering", label: "Engineering & Submittals" },
                            { id: "meetings", label: "Meetings & Communications" },
                            { id: "hse", label: "HSE, Incidents & Training" },
                        ] as const
                    ).map((grp) => (
                        <button
                            key={grp.id}
                            type="button"
                            onClick={() => setDomainFilter(grp.id)}
                            className={`px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap border transition-colors ${
                                domainFilter === grp.id
                                    ? "bg-foreground text-background border-foreground"
                                    : "bg-background text-muted-foreground border-border hover:text-foreground"
                            }`}
                        >
                            {grp.label}
                        </button>
                    ))}
                </div>

                {/* Compact Category Selector Cards */}
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
                    {visibleCategories.map((cat) => {
                        const Icon = cat.icon;
                        const isSelected = !showAllSections && activeCategoryMeta.id === cat.id;
                        return (
                            <button
                                key={cat.id}
                                type="button"
                                onClick={() => handleSelectTab(cat.id)}
                                className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                                    isSelected
                                        ? "bg-[#e42b0c] text-white border-[#e42b0c] shadow-xs"
                                        : "bg-background hover:bg-muted/60 text-foreground border-border hover:border-[#e42b0c]/40"
                                }`}
                            >
                                <div className="flex items-center gap-2 min-w-0">
                                    <Icon
                                        className={`w-4 h-4 shrink-0 ${
                                            isSelected ? "text-white" : "text-[#e42b0c]"
                                        }`}
                                    />
                                    <span className="text-xs font-semibold truncate">
                                        {cat.shortLabel}
                                    </span>
                                </div>
                                {cat.count !== null && (
                                    <span
                                        className={`text-[11px] font-bold px-1.5 py-0.5 rounded tabular-nums shrink-0 ${
                                            isSelected
                                                ? "bg-white/20 text-white"
                                                : "bg-muted text-muted-foreground"
                                        }`}
                                    >
                                        {cat.count}
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* ═════════════════════════════════════════════════════════════
                FOCUSED WORKSPACE PANEL (ONLY ACTIVE TAB BY DEFAULT!)
               ═════════════════════════════════════════════════════════════ */}
            {showAllSections ? (
                <div className="space-y-5">
                    {visibleCategories.map((cat) => renderTabPanel(cat.id))}
                </div>
            ) : (
                renderTabPanel(activeCategoryMeta.id)
            )}

            {/* ═════════════════════════════════════════════════════════════
                ALL MOUNTED DOCUMENT MODALS & CONFIRMATION DIALOGS
               ═════════════════════════════════════════════════════════════ */}
            <ProjectScopeModal />

            <ProjectTechnicalHandoverModal
                isOpen={showHandoverModal}
                onClose={() => setShowHandoverModal(false)}
                handoverData={selectedHandover}
                isViewOnly={isHandoverViewOnly}
                onSaveSuccess={fetchHandovers}
            />

            <ToolBoxTalkModal
                isOpen={showToolBoxTalkModal}
                onClose={() => {
                    setShowToolBoxTalkModal(false);
                    fetchToolBoxTalks();
                }}
                onSuccess={fetchToolBoxTalks}
                editId={toolBoxTalkEditId}
            />

            <TrainingDetailModal
                isOpen={showTrainingDetailModal}
                onClose={() => {
                    setShowTrainingDetailModal(false);
                    fetchTrainingDetails();
                }}
                onSuccess={() => {
                    fetchTrainingDetails();
                    setShowTrainingDetailModal(false);
                }}
                editId={trainingDetailEditId}
            />

            <IncidentRecordModal
                isOpen={showIncidentRecordModal}
                onClose={() => setShowIncidentRecordModal(false)}
                record={selectedIncidentRecord}
                isViewOnly={isIncidentRecordViewOnly}
                onSuccess={fetchIncidentRecords}
            />

            <ConfirmModal
                isOpen={handoverToDelete !== null}
                onCancel={() => setHandoverToDelete(null)}
                onConfirm={confirmDeleteHandover}
                title="Delete Technical Handover"
                message="Are you sure you want to delete this technical handover? This action cannot be undone."
                confirmText="Delete"
            />

            <ToolsListModal />
            <MaterialReceivingModal />
            <DailyProgressReportModal />

            {confirmAction && (
                <ConfirmModal
                    isOpen={isConfirmModalOpen}
                    title={confirmAction.title}
                    message={confirmAction.message}
                    onConfirm={() => {
                        confirmAction.onConfirm();
                        setIsConfirmModalOpen(false);
                        setConfirmAction(null);
                    }}
                    onCancel={() => {
                        setIsConfirmModalOpen(false);
                        setConfirmAction(null);
                    }}
                    type="danger"
                    confirmText="Delete"
                />
            )}

            <ErrorBoundary>
                <ProjectSpotCheckSiteModal
                    isOpen={showSpotCheckSiteModal}
                    onClose={() => setShowSpotCheckSiteModal(false)}
                    spotCheck={selectedSpotCheckSite}
                    isViewOnly={isSpotCheckSiteViewOnly}
                    onSuccess={fetchSpotCheckSites}
                />
            </ErrorBoundary>

            <DprDetailsModal
                isOpen={!!dprViewMode}
                onClose={() => setDprViewMode(null)}
                report={selectedReportForDetails}
                viewMode={dprViewMode}
            />

            <ConfirmModal
                isOpen={!!dprToDelete}
                title="Delete Report"
                message="Are you sure you want to delete this report? This action cannot be undone."
                confirmText="Delete"
                cancelText="Cancel"
                type="danger"
                onConfirm={confirmDeleteDpr}
                onCancel={() => setDprToDelete(null)}
            />

            <ConfirmModal
                isOpen={!!momToDelete}
                title="Delete Meeting"
                message="Are you sure you want to delete this meeting? This action cannot be undone."
                confirmText="Delete"
                cancelText="Cancel"
                type="danger"
                onConfirm={confirmDeleteMom}
                onCancel={() => setMomToDelete(null)}
            />

            {showMomModal && (
                <MomMeetingModal
                    show={showMomModal}
                    onHide={() => setShowMomModal(false)}
                    onSubmit={handleMomSubmit}
                    meeting={selectedMom}
                    isViewOnly={isMomViewOnly}
                />
            )}

            <ItemProcurementModal
                isOpen={showProcurementModal}
                onClose={() => setShowProcurementModal(false)}
                onSubmit={handleProcurementSubmit}
                sites={sites}
                initialData={selectedProcurement}
            />

            {selectedProcurement && showProcurementDetails && (
                <ItemProcurementDetailsModal
                    isOpen={showProcurementDetails}
                    onClose={() => setShowProcurementDetails(false)}
                    procurement={selectedProcurement}
                />
            )}

            <ConfirmModal
                isOpen={!!procurementToDelete}
                title="Delete Procurement"
                message="Are you sure you want to delete this procurement? This action cannot be undone."
                confirmText="Delete"
                cancelText="Cancel"
                type="danger"
                onConfirm={confirmDeleteProcurement}
                onCancel={() => setProcurementToDelete(null)}
            />

            <MeetingMinutesExecutionModal
                show={showMomExecutionModal}
                onHide={() => setShowMomExecutionModal(false)}
                onSubmit={handleMomExecutionSubmit}
                meeting={selectedMomExecution}
                isViewOnly={isMomExecutionViewOnly}
            />

            <ConfirmModal
                isOpen={momExecutionToDelete !== null}
                onCancel={() => setMomExecutionToDelete(null)}
                onConfirm={confirmDeleteMomExecution}
                title="Delete Execution Meeting"
                message="Are you sure you want to delete this meeting? This action cannot be undone."
                confirmText="Delete"
                cancelText="Cancel"
                type="danger"
            />
        </div>
    );
};
