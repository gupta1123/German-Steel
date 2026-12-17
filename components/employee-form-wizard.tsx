"use client";

import React, { useState, useId, useEffect, useRef } from "react";
import { EmployeePhotoPicker } from '@/components/employee-photo-picker';
import { EmployeeProfilePhotoEditor, invalidateEmployeePhoto } from '@/components/employee-profile-photo';
import { employeePhotoApi, createdEmployeeId } from '@/lib/employee-photo-api';
import { format } from "date-fns";
import { cn } from "@/lib/utils"; 

// UI Components
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { EmployeeDistricts, TeamCoverage, type DistrictSelection } from "@/components/employee-working-area";
import { Checkbox } from "@/components/ui/checkbox";
import { SalesRegionPicker } from "@/components/sales-region-picker";
import { useAuth } from "@/components/auth-provider";
import { canManageEmployeeAssignments, hasManagerPrivileges } from "@/lib/auth";
import { getApiErrorMessage } from "@/lib/api-error";
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { SpacedCalendar } from '@/components/ui/spaced-calendar';
import { Separator } from "@/components/ui/separator";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";

// Icons
import { 
  Eye, 
  EyeOff, 
  CalendarIcon, 
  User, 
  Briefcase,
  MapPin, 
  Lock, 
  CheckCircle2, 
  RefreshCw,
  Loader2,
  ShieldAlert,
} from 'lucide-react';

import { teamsApi, type TeamEmployee, type TeamRegion } from "@/lib/teams-api";
import { getEmployeeRoleFormValue } from "@/lib/employee-role";
import { salesSegments, segmentsForRole, roleForSegments, fetchFieldOfficerRoles, FIELD_EXECUTIVE_ROLE_LABELS, FIELD_EXECUTIVE_ROLE_DESCRIPTIONS, type EmployeeAccessRole } from "@/lib/employee-access-roles";
import { useGuardedRouter, useUnsavedChanges } from "@/components/unsaved-changes-provider";
import { useDashboardHeader } from "@/components/dashboard-header-context";

// --- Types & Initial State ---

interface NewEmployeeState {
  firstName: string;
  lastName: string;
  mobile: string;
  secondaryMobile: string;
  department: string;
  email: string;
  role: string;
  fieldOfficerRole: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  country: string;
  pincode: string;
  dateOfJoining: string;
  userName: string;
  password: string;
}

type NewEmployeeField = keyof NewEmployeeState;

const initialNewEmployeeState: NewEmployeeState = {
  firstName: "",
  lastName: "",
  mobile: "",
  secondaryMobile: "",
  department: "Sales",
  email: "",
  role: "",
  fieldOfficerRole: "",
  addressLine1: "",
  addressLine2: "",
  city: "",
  state: "",
  country: "India",
  pincode: "",
  dateOfJoining: "",
  userName: "",
  password: "",
};

type EmployeeFormMode = "create" | "edit";

interface EmployeeFormWizardProps {
  mode: EmployeeFormMode;
  employeeId?: number;
}

const mapEmployeeDtoToState = (employee: TeamEmployee): NewEmployeeState => {
  const normalizedDoJ = employee.dateOfJoining
    ? employee.dateOfJoining.split('T')[0]
    : "";
  const normalizedRole = getEmployeeRoleFormValue(employee.role);

  return {
    firstName: employee.firstName || "",
    lastName: employee.lastName || "",
    mobile: employee.mobile
      ? String(employee.mobile)
      : "",
    secondaryMobile: employee.secondaryMobile
      ? String(employee.secondaryMobile)
      : "",
    department: employee.department || "",
    email: employee.email || "",
    role: normalizedRole,
    fieldOfficerRole: normalizedRole === 'Field Officer' ? employee.role.trim().toUpperCase().replace(/^ROLE_/, '') : '',
    addressLine1: employee.addressLine1 || "",
    addressLine2: employee.addressLine2 || "",
    city: employee.city || "",
    state: employee.state || "",
    country: employee.country || "India",
    pincode: employee.pincode ? String(employee.pincode) : "",
    dateOfJoining: normalizedDoJ,
    userName: employee.userName || "",
    password: "",
  };
};

const generateTemporaryPassword = () => {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const random = Array.from({ length: 10 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join("");
  return `${random}@9`;
};


export default function EmployeeFormWizard({ mode, employeeId }: EmployeeFormWizardProps) {
  const router = useGuardedRouter();
  const isEditMode = mode === "edit";
  const { token, userRole, currentUser, isLoading: authLoading } = useAuth();
  const managerEdit = isEditMode && hasManagerPrivileges(userRole, currentUser);
  const pageTitle = isEditMode ? "Edit Employee" : "Add Employee";
  const pageSubtitle = isEditMode ? "Update personal details, sales segments and working area" : "Create a new user profile";
  const primaryActionLabel = isEditMode ? "Update Employee" : "Create Employee";
  
  // State
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoValidating, setPhotoValidating] = useState(false);
  const [photoValidationError, setPhotoValidationError] = useState<string | null>(null);
  const [createdPhotoTarget, setCreatedPhotoTarget] = useState<{ id: number | null } | null>(null);
  const [photoUploadError, setPhotoUploadError] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const submitLock = useRef(false);
  const [newEmployee, setNewEmployee] = useState<NewEmployeeState>(initialNewEmployeeState);
  const [baselineEmployee, setBaselineEmployee] = useState<NewEmployeeState>(initialNewEmployeeState);
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showBackConfirmDialog, setShowBackConfirmDialog] = useState(false);
  const [isFormReady, setIsFormReady] = useState(!isEditMode);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [regionOptions, setRegionOptions] = useState<TeamRegion[] | null>(null);
  const [selectedRegionIds, setSelectedRegionIds] = useState<number[]>([]);
  const [baselineRegionIds, setBaselineRegionIds] = useState<number[]>([]);
  const [saveError, setSaveError] = useState('');
  const [employeeTeamId, setEmployeeTeamId] = useState<number | null>(null);
  const [districts, setDistricts] = useState<DistrictSelection | null>(null);
  const districtsChanged = districts && (districts.original.length !== districts.selected.length ||
    districts.selected.some(id => !districts.original.includes(id)));
  const selectedSegments = segmentsForRole(newEmployee.fieldOfficerRole);
  const regionsChanged = selectedRegionIds.length !== baselineRegionIds.length || selectedRegionIds.some(id => !baselineRegionIds.includes(id));
  const invalidRegions = regionsChanged && selectedRegionIds.some(id => !regionOptions?.some(region => region.active && region.id === id));
  const [usernameWasEdited, setUsernameWasEdited] = useState(false);
  const [fieldOfficerRoles, setFieldOfficerRoles] = useState<EmployeeAccessRole[]>([]);
  const [rolesLoading, setRolesLoading] = useState(false);
  const [rolesError, setRolesError] = useState('');
  const [rolesRetry, setRolesRetry] = useState(0);

  const employeeFormIsDirty = isFormReady && (
    photoFile !== null || photoValidating || (!createdPhotoTarget && JSON.stringify(newEmployee) !== JSON.stringify(baselineEmployee)) ||
    regionsChanged || !!districtsChanged
  );
  const { markSaved } = useUnsavedChanges(employeeFormIsDirty);
  
  // Validation State
  const [mobileError, setMobileError] = useState<string | null>(null);
  const [secondaryMobileError, setSecondaryMobileError] = useState<string | null>(null);
  const [cityError, setCityError] = useState<string | null>(null);
  
  // IDs for accessibility
  const rawUsernameId = useId();
  const rawPasswordId = useId();
  const usernameFieldId = `addEmployeeUser-${rawUsernameId.replace(/:/g, '')}`;
  const passwordFieldId = `addEmployeePass-${rawPasswordId.replace(/:/g, '')}`;

  const canAssign = canManageEmployeeAssignments(userRole, currentUser);
  const backPath = managerEdit ? '/dashboard' : '/dashboard/employees';
  // The edit contract enumerates all seven combinations, including RETAIL_FE.
  const roleOptions = isEditMode ? Object.entries(FIELD_EXECUTIVE_ROLE_LABELS).map(([employeeRole, displayName]) => ({
    employeeRole, displayName, accessDescription: FIELD_EXECUTIVE_ROLE_DESCRIPTIONS[employeeRole],
  })) : fieldOfficerRoles;


  useEffect(() => {
    if (!token || isEditMode || newEmployee.role !== 'Field Officer') return;
    const controller = new AbortController();
    setRolesLoading(true);
    setRolesError('');
    fetchFieldOfficerRoles(process.env.NEXT_PUBLIC_API_BASE_URL || 'http://ec2-18-211-58-135.compute-1.amazonaws.com:8081', token, controller.signal)
      .then(roles => { if (!controller.signal.aborted) setFieldOfficerRoles(roles); })
      .catch(error => { if (!controller.signal.aborted) { setFieldOfficerRoles([]); setRolesError(error instanceof Error ? error.message : 'Unable to load roles.'); } })
      .finally(() => { if (!controller.signal.aborted) setRolesLoading(false); });
    return () => controller.abort();
  }, [token, isEditMode, newEmployee.role, rolesRetry]);

  const resetFormState = (
    state: NewEmployeeState = initialNewEmployeeState,
    regionIds: number[] = []
  ) => {
    setNewEmployee(state);
    setBaselineEmployee(state);
    setSelectedRegionIds(regionIds);
    setBaselineRegionIds(regionIds);
    setShowPassword(false);
    setSaveError('');
    setUsernameWasEdited(false);
    setMobileError(null);
    setSecondaryMobileError(null);
    setCityError(null);
  };

  // Reset form when navigating from employees list (create mode only)
  useEffect(() => {
    if (!isEditMode && typeof window !== 'undefined') {
      const navigationState = sessionStorage.getItem('addEmployee.navigation');
      if (navigationState === 'fromEmployeesList') {
        resetFormState(initialNewEmployeeState);
        sessionStorage.removeItem('addEmployee.navigation');
      }
    }
  }, [isEditMode]);

  // Load existing employee for edit mode
  useEffect(() => {
    let rafId: number | null = null;

    if (!isEditMode) {
      setIsFormReady(false);
      const createDefaults = {
        ...initialNewEmployeeState,
        dateOfJoining: format(new Date(), "yyyy-MM-dd"),
        password: generateTemporaryPassword(),
      };
      resetFormState(createDefaults);
      setLoadError(null);
      if (typeof window !== 'undefined') {
        rafId = window.requestAnimationFrame(() => setIsFormReady(true));
      } else {
        setIsFormReady(true);
      }

      return () => {
        if (rafId && typeof window !== 'undefined') {
          window.cancelAnimationFrame(rafId);
        }
      };
    }

    if (!employeeId) {
      setLoadError("Missing employee identifier.");
      return;
    }

    if (authLoading) return;
    let cancelled = false;
    const loadEmployee = async () => {
      try {
        setIsFormReady(false);
        setLoadError(null);
        if (!token) throw new Error('Authentication token not found. Please sign in again.');
        // Documented direct lookup: GET /api/common/employees/{employeeId} (CommonDataController.java:139)
        const data = await teamsApi.getEmployeeById(token, Number(employeeId));
        if (cancelled) return;
        if (data.id !== employeeId) throw new Error('Received a different employee profile.');
        setEmployeeTeamId(data.teamId);
        setDistricts(null);
        resetFormState(mapEmployeeDtoToState(data), [...new Set(data.regionIds)]);
        setIsFormReady(true);
      } catch (error) {
        if (cancelled) return;
        setLoadError(error instanceof Error ? error.message : "Failed to load employee.");
      }
    };

    void loadEmployee();
    return () => { cancelled = true; };
  }, [isEditMode, employeeId, token, authLoading]);

  useEffect(() => {
    if (isEditMode || usernameWasEdited) return;

    const suggestedUsername = [newEmployee.firstName, newEmployee.lastName]
      .map((part) => part.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_"))
      .filter(Boolean)
      .join("_");

    setNewEmployee((current) =>
      current.userName === suggestedUsername ? current : { ...current, userName: suggestedUsername }
    );
  }, [isEditMode, newEmployee.firstName, newEmployee.lastName, usernameWasEdited]);

  // Handle back button click
  const handleBackClick = React.useCallback(() => {
    if (employeeFormIsDirty) {
      setShowBackConfirmDialog(true);
    } else {
      router.push(backPath);
    }
  }, [employeeFormIsDirty, router, backPath]);

  useDashboardHeader({
    heading: pageTitle,
    subheading: pageSubtitle,
    onBack: handleBackClick,
  });

  // Confirm navigation back
  const handleConfirmBack = () => {
    setShowBackConfirmDialog(false);
    markSaved();
    router.push(backPath);
  };

  // --- Handlers ---

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const target = e.currentTarget;
    const datasetField = target.dataset.field as NewEmployeeField | undefined;
    const fieldName = datasetField ?? (target.name as NewEmployeeField);
    if (!fieldName) return;
    let { value } = target;

    if (fieldName === "userName") setUsernameWasEdited(true);

    // Phone Validation
    if (fieldName === 'mobile' || fieldName === 'secondaryMobile') {
      const digitsOnly = (value || '').replace(/\D/g, '');
      const capped = digitsOnly.slice(0, 10);
      const digitCount = capped.length;
      const err = digitCount > 0 && digitCount < 10 ? 'Must be 10 digits' : null;
      
      if (fieldName === 'mobile') setMobileError(err);
      if (fieldName === 'secondaryMobile') setSecondaryMobileError(err);
      value = capped;
    }

    // City Validation
    if (fieldName === 'city') {
      const textOnly = value.replace(/[0-9]/g, '');
      if (textOnly !== value) {
        setCityError('City cannot contain numbers');
        value = textOnly;
      } else {
        setCityError(null);
      }
    }

    setNewEmployee((prev) => ({ ...prev, [fieldName]: value }));
  };

  const roleChanged = newEmployee.role !== baselineEmployee.role || newEmployee.fieldOfficerRole !== baselineEmployee.fieldOfficerRole;
  const roleValid = newEmployee.role !== 'Field Officer' || (isEditMode && !roleChanged) ||
    (!rolesLoading && !rolesError && roleOptions.some(role => role.employeeRole === newEmployee.fieldOfficerRole));
  const mobileValid = newEmployee.mobile.length === 10 && !newEmployee.mobile.startsWith('0');
  const secondaryMobileValid = !newEmployee.secondaryMobile ||
    (isEditMode && newEmployee.secondaryMobile === baselineEmployee.secondaryMobile) ||
    (newEmployee.secondaryMobile.length === 10 && !newEmployee.secondaryMobile.startsWith('0'));
  const emailValid = !isEditMode || newEmployee.email === baselineEmployee.email || !newEmployee.email.trim() ||
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmployee.email.trim());
  const formIsValid = emailValid && roleValid && !invalidRegions && secondaryMobileValid && (isEditMode
    ? employeeFormIsDirty && canAssign &&
      (newEmployee.mobile === baselineEmployee.mobile || mobileValid) &&
      (newEmployee.firstName === baselineEmployee.firstName || !!newEmployee.firstName.trim()) &&
      (newEmployee.lastName === baselineEmployee.lastName || !!newEmployee.lastName.trim())
    : !!(newEmployee.firstName.trim() && newEmployee.lastName.trim() && mobileValid &&
      newEmployee.department && newEmployee.role && newEmployee.userName.trim() && newEmployee.password.trim().length >= 8)
  ) && !mobileError && !secondaryMobileError;

  const handleSubmit = async () => {
    if (!formIsValid || submitLock.current || photoBusy || photoValidating || photoValidationError || createdPhotoTarget) return;
    submitLock.current = true;
    try {
      setIsSubmitting(true);
      setSaveError('');
      
      if (!token) {
        alert('Authentication token not found. Please log in again.');
        return;
      }

      const roleForApi = newEmployee.role === 'Manager' || newEmployee.role === 'Regional Manager' 
        ? 'MANAGER' 
        : newEmployee.role === 'Field Officer' ? newEmployee.fieldOfficerRole
        : newEmployee.role === 'Supervisor' ? 'ZONAL_SUPERVISOR'
        : newEmployee.role;

      const mobileNum = Number(newEmployee.mobile);
      const secondaryMobileNum = newEmployee.secondaryMobile ? Number(newEmployee.secondaryMobile) : null;

      const employeePayload: Record<string, unknown> = {
        firstName: newEmployee.firstName.trim(),
        lastName: newEmployee.lastName.trim(),
        mobile: isEditMode ? newEmployee.mobile : mobileNum,
        secondaryMobile: isEditMode ? newEmployee.secondaryMobile || null : secondaryMobileNum,
        department: newEmployee.department,
        email: newEmployee.email.trim() || null,
        role: roleForApi,
        addressLine1: newEmployee.addressLine1.trim(),
        addressLine2: newEmployee.addressLine2.trim(),
        city: newEmployee.city.trim(),
        state: newEmployee.state.trim(),
        country: newEmployee.country,
        pincode: newEmployee.pincode ? String(newEmployee.pincode).trim() : null,
        dateOfJoining: newEmployee.dateOfJoining || null,
      };

      const baseUrl = process.env.NEXT_PUBLIC_API_BASE_URL || 'http://ec2-18-211-58-135.compute-1.amazonaws.com:8081';

      if (!isEditMode) {
        // Use documented create-with-credentials contract; do not expose password in logs
        const createPayload = {
          ...employeePayload,
          employeeRole: roleForApi,
          ...(selectedRegionIds.length > 0 ? { regionIds: selectedRegionIds } : {}),
          username: newEmployee.userName.trim(),
          password: newEmployee.password,
          userRole: roleForApi === 'MANAGER' ? 'MANAGER' : 'EMPLOYEE',
        };

        const createRes = await fetch(`${baseUrl}/api/auth/employees-with-credentials`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(createPayload),
        });
        if (!createRes.ok) {
          let msg = await getApiErrorMessage(createRes, 'Unable to create employee.');
          // Map duplicate entry to user-friendly field hint
          if (msg.toLowerCase().includes('duplicate')) msg = 'Duplicate record — mobile, email or username already exists. Use a unique value.';
          throw new Error(msg || `Create failed (${createRes.status})`);
        }

        const created = await createRes.json().catch(() => null) as Record<string, unknown> | null;
        const createdId = createdEmployeeId(created);
        if (photoFile) {
          try {
            if (!createdId) throw new Error('The server did not return the new employee ID. Open Employees to add the picture.');
            await employeePhotoApi.save(createdId, token, photoFile, 'add');
            invalidateEmployeePhoto(createdId);
          } catch (photoError) {
            setCreatedPhotoTarget({ id: createdId });
            setPhotoUploadError(photoError instanceof Error ? photoError.message : 'Unable to upload the profile picture.');
            toast.warning('Employee created, but the profile picture was not saved.');
            return;
          }
        }
        toast.success("Employee created", { duration: 3000 });
        markSaved();
        router.push(createdId ? `/dashboard/employees/${createdId}` : '/dashboard/employees');
        return;
      } else {
        if (!employeeId) throw new Error("Invalid employee id");

        // Send only changed profile fields. Region replacement is a separate operation.
        const profilePayload = Object.fromEntries(Object.entries(employeePayload).filter(([key]) =>
          key === 'role' ? roleChanged && canAssign : newEmployee[key as NewEmployeeField] !== baselineEmployee[key as NewEmployeeField]
        ));
        const profileChanged = Object.keys(profilePayload).length > 0;
        if (profileChanged) {
          await teamsApi.updateEmployeeProfile(token, employeeId, profilePayload);
          setBaselineEmployee(newEmployee);
        }
        if (regionsChanged) {
          try {
            await teamsApi.updateEmployeeRegions(token, employeeId, selectedRegionIds);
            setBaselineRegionIds(selectedRegionIds);
          } catch (cause) {
            const reason = cause instanceof Error ? cause.message : 'Please try again.';
            throw new Error(`${profileChanged ? 'Profile saved. ' : ''}Sales regions were not saved. ${reason}`);
          }
        }

        if (districts && districtsChanged) {
          try {
            await teamsApi.updateEmployeeDistricts(token, employeeId, districts.selected);
            setDistricts({ ...districts, original: districts.selected });
          } catch (cause) {
            const reason = cause instanceof Error ? cause.message : 'Please try again.';
            throw new Error(`${profileChanged || regionsChanged ? 'Other changes saved. ' : ''}Districts were not saved. ${reason}`);
          }
        }

        toast.success("Employee updated", { duration: 3000 });
        markSaved();
        router.push(backPath);
      }
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Could not save employee');
      toast.error(error instanceof Error ? error.message : 'Could not save employee', { duration: 3000 });
    } finally {
      submitLock.current = false;
      setIsSubmitting(false);
    }
  };

  const finishCreatedEmployee = () => {
    markSaved();
    const id = createdPhotoTarget?.id;
    router.push(id ? `/dashboard/employees/${id}` : '/dashboard/employees');
  };

  const retryPhotoUpload = async () => {
    if (!createdPhotoTarget?.id || !photoFile || !token || submitLock.current || photoBusy || photoValidating || photoValidationError) return;
    submitLock.current = true; setIsSubmitting(true); setPhotoUploadError(null);
    try {
      // The first upload could have reached the server even if its response was
      // interrupted. Pick POST/PUT using the actual saved-photo state.
      const existing = await employeePhotoApi.get(createdPhotoTarget.id, token);
      await employeePhotoApi.save(createdPhotoTarget.id, token, photoFile, existing ? 'replace' : 'add');
      invalidateEmployeePhoto(createdPhotoTarget.id);
      toast.success('Profile picture saved.'); finishCreatedEmployee();
    } catch (error) { setPhotoUploadError(error instanceof Error ? error.message : 'Unable to save the profile picture.'); }
    finally { submitLock.current = false; setIsSubmitting(false); }
  };

  if (createdPhotoTarget) {
    return <Card className="mx-auto max-w-xl"><CardHeader><CardTitle>Employee created</CardTitle><CardDescription>The employee account is saved. The profile picture still needs to be uploaded.</CardDescription></CardHeader><CardContent className="space-y-4">
      {photoUploadError && <p role="alert" className="text-sm text-destructive">{photoUploadError}</p>}
      {createdPhotoTarget.id && <EmployeePhotoPicker file={photoFile} onChange={setPhotoFile} disabled={isSubmitting} onValidatingChange={setPhotoValidating} onErrorChange={setPhotoValidationError} />}
      <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={isSubmitting || photoValidating} onClick={finishCreatedEmployee}>Continue without picture</Button>{createdPhotoTarget.id && <Button disabled={isSubmitting || photoValidating || !!photoValidationError || !photoFile} onClick={() => void retryPhotoUpload()}>{isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Retry picture upload</Button>}</div>
    </CardContent></Card>;
  }

  if (isEditMode && !authLoading && !canAssign) {
    return <p role="alert" className="p-6">You do not have permission to edit employees.</p>;
  }

  if (isEditMode && loadError) {
    return (
      <div className="flex flex-col items-center justify-center py-20 space-y-4">
        <p className="text-sm text-red-500">Failed to load employee details.</p>
        <p className="text-sm text-muted-foreground text-center">{loadError}</p>
        <Button onClick={() => router.push(backPath)}>Back to Employees</Button>
      </div>
    );
  }

  if (!isFormReady) {
    return <EmployeeFormSkeleton />;
  }

  return (
    <div className="mx-auto w-full max-w-6xl pb-3 pt-0 text-foreground">
      {isEditMode && (
        <div className="mb-3 flex items-start gap-2.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2.5 text-xs text-slate-700 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-100">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
          <p>{newEmployee.firstName} {newEmployee.lastName} · Employee #{employeeId} · Changes here keep the existing login and designation.</p>
        </div>
      )}

      <Card className="mx-auto flex flex-col gap-0 overflow-hidden border-border/80 py-0 shadow-sm">
                {!isEditMode && <CardHeader className="border-b border-border/60 px-5 py-3 [.border-b]:pb-3">
                    <div className="flex items-center gap-3">
                       <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                         <User className="h-4 w-4" />
                       </div>
                       <div>
                         <CardTitle className="text-base font-semibold tracking-tight">Employee profile</CardTitle>
                         <CardDescription className="text-xs text-muted-foreground">Identity, work assignment, address, and account access</CardDescription>
                       </div>
                    </div>
                </CardHeader>}
                
                <CardContent className={cn("flex-1", isEditMode ? "p-4" : "px-5 pb-5 pt-4")}>
                    <div className="space-y-5">
                      {!managerEdit && <section className="rounded-lg border bg-muted/10 p-3 sm:px-4" aria-label="Employee profile picture">
                        {isEditMode && employeeId ? <EmployeeProfilePhotoEditor key={employeeId} employeeId={employeeId} name={`${newEmployee.firstName} ${newEmployee.lastName}`.trim()} disabled={isSubmitting} onBusyChange={setPhotoBusy} /> : <EmployeePhotoPicker file={photoFile} onChange={setPhotoFile} disabled={isSubmitting} onValidatingChange={setPhotoValidating} onErrorChange={setPhotoValidationError} />}
                      </section>}
                            {/* STEP 1: PERSONAL */}
                            {(
                                <div className="grid gap-4">
                                      <div className="flex items-start gap-2.5">
                                        <User className="mt-0.5 h-4 w-4 text-muted-foreground" />
                                        <div>
                                        <h3 className="text-sm font-semibold tracking-tight">Personal details</h3>
                                        <p className="mt-0.5 text-xs text-muted-foreground">Basic identity and contact information</p>
                                        </div>
                                      </div>
                                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
                                        <div className="space-y-2">
                                            <Label htmlFor="firstName">First Name <span className="text-red-500">*</span></Label>
                                            <Input id="firstName" name="firstName" placeholder="e.g. John" value={newEmployee.firstName} onChange={handleInputChange} className="h-9 bg-background" autoFocus />
                                        </div>
                                        <div className="space-y-2">
                                            <Label htmlFor="lastName">Last Name <span className="text-red-500">*</span></Label>
                                            <Input id="lastName" name="lastName" placeholder="e.g. Doe" value={newEmployee.lastName} onChange={handleInputChange} className="h-9 bg-background" />
                                        </div>
                                    
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 lg:grid-cols-3">
                                        <div className="space-y-2">
                                            <Label htmlFor="mobile">Mobile <span className="text-red-500">*</span></Label>
                                            <Input 
                                                id="mobile" 
                                                name="mobile" 
                                                placeholder="9876543210" 
                                                maxLength={10} 
                                                inputMode="numeric"
                                                className={cn("h-9 bg-background", mobileError ? "border-red-500/50 focus-visible:ring-red-500" : "")}
                                                value={newEmployee.mobile} 
                                                onChange={handleInputChange} 
                                            />
                                            {mobileError && <span className="text-xs text-red-500 font-medium">{mobileError}</span>}
                                        </div>
                                        <div className="space-y-2">
                                            <Label htmlFor="secondaryMobile">Secondary Mobile</Label>
                                            <Input 
                                                id="secondaryMobile" 
                                                name="secondaryMobile" 
                                                placeholder="Optional" 
                                                maxLength={10} 
                                                inputMode="numeric"
                                                className={cn("h-9 bg-background", secondaryMobileError ? "border-red-500/50 focus-visible:ring-red-500" : "")}
                                                value={newEmployee.secondaryMobile} 
                                                onChange={handleInputChange} 
                                            />
                                             {secondaryMobileError && <span className="text-xs text-red-500 font-medium">{secondaryMobileError}</span>}
                                        </div>
                                        {isEditMode && <div className="space-y-2">
                                          <Label htmlFor="employee-email">Email</Label>
                                          <Input id="employee-email" type="email" name="email" value={newEmployee.email} onChange={handleInputChange} />
                                          {!emailValid && <p role="alert" className="text-xs text-destructive">Enter a valid email address.</p>}
                                        </div>}
                                    </div>
                                </div>
                            )}

                            {/* STEP 2: WORK */}
                            {(
                                <div className="space-y-4">
                                        <Separator />
                                        <div className="flex items-start gap-2.5">
                                          <Briefcase className="mt-0.5 h-4 w-4 text-muted-foreground" />
                                          <div>
                                          <h3 className="text-sm font-semibold tracking-tight">Work and role</h3>
                                          <p className="mt-0.5 text-xs text-muted-foreground">Department, role and working area</p>
                                          </div>
                                        </div>
                                    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                                        <div className="space-y-2">
                                            <Label htmlFor="employee-department">Department <span className="text-red-500">*</span></Label>
                                            <Select value={newEmployee.department} onValueChange={(val) => setNewEmployee({ ...newEmployee, department: val })}>
                                                <SelectTrigger id="employee-department" className="h-9 w-full bg-background">
                                                    <SelectValue placeholder="Select Department" />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    {Array.from(new Set(['Sales', 'Marketing', baselineEmployee.department])).filter(Boolean).map(department => (
                                                      <SelectItem key={department} value={department}>{department}</SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        </div>
                                        <div className="space-y-2">
                                            <Label>Assigned Role <span className="text-red-500">*</span></Label>
                                            <Select
                                                disabled={isSubmitting || (isEditMode && !canAssign)}
                                                value={newEmployee.role}
                                                onValueChange={(val) => {
                                                    setNewEmployee({ ...newEmployee, role: val, fieldOfficerRole: val === newEmployee.role ? newEmployee.fieldOfficerRole : '' });
                                                }}
                                            >
                                                <SelectTrigger aria-label="Assigned role" className="h-9 w-full bg-background">
                                                    <SelectValue placeholder="Select Role" />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    {isEditMode && !['Field Officer','Supervisor','Manager'].includes(baselineEmployee.role) && baselineEmployee.role && <SelectItem value={baselineEmployee.role}>{baselineEmployee.role}</SelectItem>}
                                                    <SelectItem value="Field Officer">Field Officer</SelectItem>
                                                    <SelectItem value="Supervisor">Zonal Supervisor</SelectItem><SelectItem value="Manager">Manager</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </div>

                                        {!isEditMode && newEmployee.role === 'Field Officer' && <div className="min-w-0 space-y-2">
                                            <Label htmlFor="field-officer-role">Field Officer Role <span className="text-red-500">*</span></Label>
                                            <Select value={newEmployee.fieldOfficerRole} onValueChange={value => setNewEmployee({ ...newEmployee, fieldOfficerRole: value })} disabled={isSubmitting || (isEditMode && !canAssign) || rolesLoading || Boolean(rolesError)}>
                                                <SelectTrigger id="field-officer-role" className="h-9 w-full bg-background"><SelectValue placeholder={rolesLoading ? 'Loading roles…' : 'Select Field Officer Role'} /></SelectTrigger>
                                                <SelectContent>{roleOptions.map(role => <SelectItem key={role.employeeRole} value={role.employeeRole}>{role.displayName}</SelectItem>)}</SelectContent>
                                            </Select>
                                            {rolesError && <div role="alert" className="text-xs text-destructive">{rolesError}<Button type="button" variant="link" size="sm" onClick={() => setRolesRetry(value => value + 1)}>Retry</Button></div>}
                                            {!rolesLoading && !rolesError && !roleOptions.length && <p role="alert" className="text-xs text-destructive">No active Field Officer roles available.</p>}
                                            {newEmployee.fieldOfficerRole && <p className="text-xs text-muted-foreground">{roleOptions.find(role => role.employeeRole === newEmployee.fieldOfficerRole)?.accessDescription}</p>}
                                        </div>}

                                    <div className="space-y-2">
                                        <Label>Date of Joining</Label>
                                        <Popover>
                                            <PopoverTrigger asChild>
                                            <Button
                                                variant={"outline"}
                                                className={cn(
                                                "h-9 w-full justify-start border-input bg-background text-left font-normal",
                                                !newEmployee.dateOfJoining && "text-muted-foreground"
                                                )}
                                            >
                                                <CalendarIcon className="mr-2 h-4 w-4" />
                                                {newEmployee.dateOfJoining ? format(new Date(newEmployee.dateOfJoining), "MMM dd, yyyy") : <span>Pick a date</span>}
                                            </Button>
                                            </PopoverTrigger>
                                            <PopoverContent className="w-auto p-0" align="start">
                                            <SpacedCalendar
                                                mode="single"
                                                selected={newEmployee.dateOfJoining ? new Date(newEmployee.dateOfJoining) : undefined}
                                                onSelect={(date) => {
                                                    if(date) setNewEmployee({...newEmployee, dateOfJoining: format(date, 'yyyy-MM-dd')})
                                                }}
                                                initialFocus
                                            />
                                            </PopoverContent>
                                        </Popover>
                                    </div>
                                    </div>

                                    {newEmployee.role === 'Field Officer' && isEditMode && (
                                      <fieldset className="space-y-2" disabled={isSubmitting || !canAssign}>
                                        <legend className="text-sm font-medium">Sales segments <span className="text-destructive">*</span></legend>
                                        <div className="flex flex-wrap gap-2">
                                          {salesSegments.map(segment => (
                                            <label key={segment} className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary/5">
                                              <Checkbox checked={selectedSegments.includes(segment)} onCheckedChange={checked => {
                                                const next = checked ? [...selectedSegments, segment] : selectedSegments.filter(item => item !== segment);
                                                setNewEmployee(prev => ({ ...prev, fieldOfficerRole: roleForSegments(next) }));
                                              }} />
                                              {segment}
                                            </label>
                                          ))}
                                        </div>
                                        <p className="text-xs text-muted-foreground">{selectedSegments.length ? 'These segments determine which sales records this field officer can access.' : 'Select at least one sales segment to change field officer access.'}</p>
                                      </fieldset>
                                    )}
                                    {token && (isEditMode || newEmployee.role) && (
                                      <SalesRegionPicker token={token} regions={regionOptions} onLoad={setRegionOptions}
                                        selected={selectedRegionIds} onChange={setSelectedRegionIds} disabled={isSubmitting || (isEditMode && !canAssign)} />
                                    )}
                                    {isEditMode && token && employeeTeamId != null && <TeamCoverage key={employeeTeamId} teamId={employeeTeamId} token={token} />}
                                    {isEditMode && token && employeeId && <EmployeeDistricts key={employeeId} employeeId={employeeId} token={token}
                                      value={districts} onChange={setDistricts} disabled={isSubmitting} />}
                                    {invalidRegions && <p role="alert" className="text-sm text-destructive">Remove unavailable regions before replacing assignments.</p>}
                                </div>
                            )}

                            {/* STEP 3: ADDRESS */}
                            {(
                                <div className="space-y-4">
                                        <Separator />
                                        <div className="flex items-start gap-2.5">
                                          <MapPin className="mt-0.5 h-4 w-4 text-muted-foreground" />
                                          <div>
                                          <h3 className="text-sm font-semibold tracking-tight">Residency</h3>
                                          <p className="mt-0.5 text-xs text-muted-foreground">Home address and location details</p>
                                          </div>
                                        </div>
                                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                      <div className="space-y-2">
                                        <Label>Address line 1</Label>
                                        <Input placeholder="Street address" className="h-9 bg-background" value={newEmployee.addressLine1} onChange={(e) => setNewEmployee({...newEmployee, addressLine1: e.target.value})} />
                                      </div>
                                      <div className="space-y-2">
                                        <Label>Address line 2</Label>
                                        <Input placeholder="Optional" className="h-9 bg-background" value={newEmployee.addressLine2} onChange={(e) => setNewEmployee({...newEmployee, addressLine2: e.target.value})} />
                                      </div>
                                    </div>
                                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                                        <div className="space-y-2">
                                            <Label>City</Label>
                                            <Input 
                                                name="city" 
                                                className={cn("h-9 bg-background", cityError ? "border-red-500/50" : "")}
                                                value={newEmployee.city} 
                                                onChange={handleInputChange} 
                                            />
                                            {cityError && <span className="text-xs text-red-500">{cityError}</span>}
                                        </div>
                                        <div className="space-y-2">
                                            <Label>State</Label>
                                            <Input 
                                                name="state" 
                                                className="h-9 bg-background"
                                                value={newEmployee.state} 
                                                onChange={handleInputChange} 
                                            />
                                        </div>
                                        <div className="space-y-2">
                                            <Label>Pincode</Label>
                                            <Input 
                                                name="pincode" 
                                                className="h-9 bg-background"
                                                value={newEmployee.pincode} 
                                                onChange={handleInputChange} 
                                            />
                                        </div>
                                        <div className="space-y-2">
                                            <Label>Country</Label>
                                            <Input value="India" disabled className="h-9 border-input/50 bg-muted/20 text-muted-foreground" />
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* STEP 4: CREDENTIALS */}
                            {!isEditMode && (
                                <div className="space-y-4 pt-1">
                                    <Separator />
                                    <div className="flex items-start gap-2.5">
                                        <Lock className="mt-0.5 h-4 w-4 text-muted-foreground" />
                                        <div>
                                            <h3 className="text-sm font-semibold tracking-tight">Account access</h3>
                                            <p className="mt-0.5 text-xs text-muted-foreground">A username and temporary password are suggested automatically.</p>
                                        </div>
                                    </div>

                                    <div className="space-y-4">
                                        <div className="space-y-2">
                                            <Label htmlFor={usernameFieldId}>Username <span className="text-red-500">*</span></Label>
                                            <Input 
                                                id={usernameFieldId}
                                                name={usernameFieldId}
                                                data-field="userName"
                                                value={newEmployee.userName}
                                                onChange={handleInputChange}
                                                className="h-9 bg-background"
                                                autoComplete="off"
                                            />
                                        </div>
                                        <div className="space-y-2">
                                            <Label htmlFor={passwordFieldId}>Password <span className="text-red-500">*</span></Label>
                                            <div className="relative">
                                                <Input 
                                                    id={passwordFieldId}
                                                    name={passwordFieldId}
                                                    data-field="password"
                                                    type={showPassword ? 'text' : 'password'}
                                                    value={newEmployee.password}
                                                    onChange={handleInputChange}
                                                    className="h-9 bg-background pr-10"
                                                    autoComplete="new-password"
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() => setShowPassword(!showPassword)}
                                                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                                                >
                                                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                                </button>
                                            </div>
                                            <div className="flex justify-end">
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="sm"
                                                    className="h-7 px-2 text-xs text-muted-foreground"
                                                    onClick={() => setNewEmployee((current) => ({ ...current, password: generateTemporaryPassword() }))}
                                                >
                                                    <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                                                    Generate another password
                                                </Button>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>

                    {saveError && <p role="alert" className="mt-3 text-sm text-destructive">{saveError}</p>}
                    {/* Action Buttons */}
                    <div className={cn("border-t border-border/60 bg-muted/15", isEditMode ? "-mx-4 -mb-4 mt-4 px-4 py-3" : "-mx-5 -mb-5 mt-6 px-5 py-4")}>
                      <div className="flex items-center justify-between gap-3">
                          <Button
                              variant="ghost"
                              onClick={handleBackClick}
                              disabled={isSubmitting || photoBusy}
                              className="text-muted-foreground hover:text-foreground"
                          >
                              Cancel
                          </Button>
                              <Button 
                                  onClick={handleSubmit} 
                                  disabled={!formIsValid || isSubmitting || photoBusy || photoValidating || !!photoValidationError}
                              className="min-w-[140px]"
                              size="sm"
                              >
                                  {isSubmitting ? (
                                      <>
                                          <Loader2 className="mr-2 h-4 w-4 animate-spin" /> {isEditMode ? "Updating..." : "Creating..."}
                                      </>
                                  ) : (
                                      <>
                                          {primaryActionLabel} <CheckCircle2 className="ml-2 h-4 w-4" />
                                      </>
                                  )}
                              </Button>
                      </div>
                    </div>
                </CardContent>
            </Card>

      {/* Back Confirmation Dialog */}
      <Dialog open={showBackConfirmDialog} onOpenChange={setShowBackConfirmDialog}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>Discard Changes?</DialogTitle>
            <DialogDescription>
              You have unsaved changes. Are you sure you want to leave? All entered data will be lost.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button 
              variant="outline" 
              onClick={() => setShowBackConfirmDialog(false)}
            >
              Continue Editing
            </Button>
            <Button 
              variant="destructive" 
              onClick={handleConfirmBack}
            >
              Yes, Leave
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const EmployeeFormSkeleton = () => {
  return (
    <div className="mx-auto w-full max-w-none space-y-3 py-4">
      <Skeleton className="h-10 w-full rounded-lg" />
      <Card className="shadow-none">
        <CardContent className="space-y-5 p-4">
          {[5, 3, 6].map((fieldCount, section) => (
            <div key={fieldCount} className="space-y-3">
              {section > 0 && <Separator />}
              <div className="space-y-1.5">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-3 w-56" />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {Array.from({ length: fieldCount }, (_, index) => <Skeleton key={index} className="h-9 w-full" />)}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
      </div>
  );
};
