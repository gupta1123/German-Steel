'use client';

import { cancellationBlock } from '@/lib/complaint-status';
import { useRemovalConfirmation } from '@/components/removal-confirmation-provider';
import { useAdminRemovalAccess } from '@/components/admin-removal-action';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { format, subDays, addDays, differenceInDays, startOfMonth } from 'date-fns';
import { useAuth } from '@/components/auth-provider';
import TaskImages from '@/components/task-images';
import { dashboardApi } from '@/lib/dashboard-api';
import { RetailAPI } from '@/lib/retail-api';
import { tasksApi, type SharedTask, type SharedTaskPriority, type SharedTaskStatus } from '@/lib/tasks-api';
import { getTaskRelatedRecord, type TaskRelatedRecord } from '@/lib/task-related-record';
import { getCorrectedRoleFlags } from '@/lib/auth';
import { getEmployeeRoleCategory } from '@/lib/employee-role';
import { sortBy } from 'lodash';
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect, type SearchableOption } from '@/components/ui/searchable-select2';
import { SpacedCalendar } from '@/components/ui/spaced-calendar';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Pagination, PaginationContent, PaginationLink, PaginationItem, PaginationPrevious, PaginationNext } from '@/components/ui/pagination';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger, SheetFooter } from '@/components/ui/sheet';
import { CalendarIcon, MoreHorizontal, PlusCircle, Filter, Clock, User, Building, MapPin, AlertTriangle, CheckCircle, Loader, Trash2, ImageIcon, Calendar as CalendarIcon2, ChevronLeft, ChevronRight } from 'lucide-react';
import { useGuardedRouter, useUnsavedChanges } from '@/components/unsaved-changes-provider';
import { DateRangeError, isDateRangeInvalid } from '@/components/date-range-error';
import { toast } from 'sonner';

interface Task {
    id: number;
    taskTitle: string;
    taskDesciption: string; // Note: API uses taskDesciption without 'r'
    dueDate: string;
    assignedToId: number;
    assignedToName: string;
    assignedById: number;
    status: string;
    priority: string;
    category: string;
    storeId: number;
    storeName: string;
    storeCity: string;
    taskType: string;
    relatedRecord?: TaskRelatedRecord | null;
}

interface Employee {
    id: number;
    employeeCode: string;
    firstName: string;
    lastName: string;
    role: string;
}

interface Store {
    id: number;
    storeName: string;
}

const getEmployeeName = (employee: Employee): string => (
    [employee.firstName, employee.lastName].filter(Boolean).join(' ').trim()
    || employee.employeeCode
    || `Employee ${employee.id}`
);

// Exact backend statuses — used verbatim in state, filters, and API calls.
const TASK_STATUSES = [
    { value: 'OPEN', label: 'Open' },
    { value: 'IN_PROGRESS', label: 'In Progress' },
    { value: 'COMPLETED', label: 'Completed' },
    { value: 'CANCELLED', label: 'Cancelled' },
] as const;

const complaintFilters = TASK_STATUSES.filter(option => option.value !== 'CANCELLED');

const normalizeTaskStatus = (status: unknown): SharedTaskStatus => {
    const normalized = String(status ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_');
    if (normalized === 'ASSIGNED') return 'OPEN';
    if (normalized === 'WORK_IN_PROGRESS') return 'IN_PROGRESS';
    if (normalized === 'COMPLETE') return 'COMPLETED';
    return (['OPEN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] as string[]).includes(normalized)
        ? (normalized as SharedTaskStatus)
        : 'OPEN';
};

const statusLabel = (status: string): string =>
    TASK_STATUSES.find((option) => option.value === status)?.label ?? status;

const priorityToApi = (priority: string): SharedTaskPriority => {
    const normalized = priority.toUpperCase();
    return ['LOW', 'MEDIUM', 'HIGH', 'URGENT'].includes(normalized)
        ? normalized as SharedTaskPriority
        : 'MEDIUM';
};

const toComplaintTask = (task: SharedTask): Task => ({
    id: task.id,
    taskTitle: task.taskTitle,
    taskDesciption: task.taskDescription,
    dueDate: task.dueDate,
    assignedToId: task.assignedToEmployeeId ?? 0,
    assignedToName: task.assignedToEmployeeName || (task.assignedToEmployeeId ? `Employee #${task.assignedToEmployeeId}` : 'Unassigned'),
    assignedById: task.assignedByEmployeeId ?? 0,
    status: normalizeTaskStatus(task.status),
    priority: task.priority.toLowerCase(),
    category: 'Complaint',
    storeId: task.clientAccountId ?? 0,
    storeName: task.clientAccountName || (task.clientAccountId ? `Store #${task.clientAccountId}` : task.projectId ? `Project #${task.projectId}` : task.institutionId ? `Institution #${task.institutionId}` : ''),
    storeCity: task.clientAccountCity,
    taskType: task.taskType || 'COMPLAINT',
    relatedRecord: getTaskRelatedRecord(task),
});

const Complaints = () => {
    const confirmRemoval = useRemovalConfirmation();
    const canRemove = useAdminRemovalAccess();
    const [tasks, setTasks] = useState<Task[]>([]);
    const [filteredTasks, setFilteredTasks] = useState<Task[]>([]);
    const [newTask, setNewTask] = useState<Task>({
        id: 0,
        taskTitle: '',
        taskDesciption: '',
        dueDate: '',
        assignedToId: 0,
        assignedToName: '',
        assignedById: 0,
        status: 'OPEN',
        priority: 'low',
        category: 'Complaint',
        storeId: 0,
        storeName: '',
        storeCity: '',
        taskType: 'complaint'
    });
    const router = useGuardedRouter();
    // Bumped to v2: v1 persisted the old today-only default (startDate == endDate == today),
    // which the hydration effect would restore over the new month-to-date default.
    const FILTER_STATE_KEY = 'complaints.filters.v3';
    const [isFiltersHydrated, setIsFiltersHydrated] = useState(false);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [isDatePopoverOpen, setIsDatePopoverOpen] = useState(false);
    const [isStartDatePopoverOpen, setIsStartDatePopoverOpen] = useState(false);
    const [isEndDatePopoverOpen, setIsEndDatePopoverOpen] = useState(false);
    const [isFilterStartDatePopoverOpen, setIsFilterStartDatePopoverOpen] = useState(false);
    const [isFilterEndDatePopoverOpen, setIsFilterEndDatePopoverOpen] = useState(false);
    const [currentPage, setCurrentPage] = useState(0);
    const [pageSize, setPageSize] = useState(10);
    const [totalPages, setTotalPages] = useState(0);
    const [filters, setFilters] = useState({
        employee: 'all',
        priority: 'all',
        status: 'all',
        search: '',
        startDate: format(startOfMonth(new Date()), 'yyyy-MM-dd'),
        endDate: format(addDays(new Date(), 60), 'yyyy-MM-dd')
    });
    const [isLoading, setIsLoading] = useState(true);
    const [allEmployees, setAllEmployees] = useState<Employee[]>([]);
    const [filterEmployees, setFilterEmployees] = useState<{ id: number; name: string }[]>([]);
    const [stores, setStores] = useState<Store[]>([]);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [expandedComplaint, setExpandedComplaint] = useState<number | null>(null);
    const [isFilterDrawerOpen, setIsFilterDrawerOpen] = useState(false);
    const [selectedTask, setSelectedTask] = useState<Task | null>(null);
    const [imageTask, setImageTask] = useState<Pick<Task, 'id' | 'taskTitle'> | null>(null);
    const [isStatusModalOpen, setIsStatusModalOpen] = useState(false);
    const [selectedStatus, setSelectedStatus] = useState<string>('');
    const [taskToUpdate, setTaskToUpdate] = useState<number | null>(null);
    const [isStoresLoading, setIsStoresLoading] = useState(false);
    const [isEmployeesLoading, setIsEmployeesLoading] = useState(false);
    const [employeeLoadError, setEmployeeLoadError] = useState<string | null>(null);
    const dateRangeInvalid = isDateRangeInvalid(filters.startDate, filters.endDate);
    const [isCreating, setIsCreating] = useState(false);
    const [updatingTaskFields, setUpdatingTaskFields] = useState<Set<string>>(new Set());
    const [dueTasks, setDueTasks] = useState<SharedTask[]>([]);
    const [dueTasksLoading, setDueTasksLoading] = useState(false);
    
    // SearchableSelect state variables
    const [selectedStore, setSelectedStore] = useState<string[]>([]);
    const [employeeOptions, setEmployeeOptions] = useState<SearchableOption[]>([]);
    const [storeOptions, setStoreOptions] = useState<SearchableOption[]>([]);

    // Pure form checks (no isModalOpen gate) so the navigation guard stays armed
    // while the discard confirmation is on screen with the form hidden.
    const taskDraftIsDirty = Boolean(
        newTask.taskTitle.trim() ||
        newTask.taskDesciption.trim() ||
        newTask.dueDate ||
        newTask.assignedToId !== 0 ||
        newTask.storeId !== 0 ||
        newTask.priority !== 'low'
    );
    // Required before Create is enabled (backend rejects blank title/assignee, and '' dueDate)
    const canCreateComplaint = newTask.taskTitle.trim() !== '' && newTask.assignedToId !== 0 && newTask.dueDate !== '';
    const statusDraftIsDirty = Boolean(selectedTask) && selectedStatus !== selectedTask?.status;
    // Navigation/unload guard only — modal closes use the local confirm below,
    // so the form dialog and the confirm dialog are never stacked.
    useUnsavedChanges(taskDraftIsDirty || statusDraftIsDirty);
    // Which form is awaiting discard confirmation (form is hidden meanwhile, state preserved)
    const [confirmTarget, setConfirmTarget] = useState<'create' | 'status' | null>(null);

    const statusOptions = TASK_STATUSES.map((option) => option.value).filter(status => status !== 'CANCELLED' || canRemove);
    const [cancellingId, setCancellingId] = useState<number | null>(null);

    const { token, userRole, userData, currentUser, teamId, correctedRoleFlags } = useAuth();
    const roleFlags = useMemo(
        () => getCorrectedRoleFlags(userRole, currentUser, correctedRoleFlags, teamId),
        [userRole, currentUser, correctedRoleFlags, teamId]
    );
    const isManager = roleFlags.isManager;

    // Due-task loading via documented GET /api/tasks/due — dynamic employeeId/dueDate (after token init to avoid use-before-init)
    useEffect(() => {
        if (!token || !newTask.assignedToId || !newTask.dueDate) {
            setDueTasks([]);
            return;
        }
        let cancelled = false;
        setDueTasksLoading(true);
        tasksApi.getDue(token, newTask.assignedToId, newTask.dueDate)
            .then((page) => { if (!cancelled) setDueTasks(page.content); })
            .catch(() => { if (!cancelled) setDueTasks([]); })
            .finally(() => { if (!cancelled) setDueTasksLoading(false); });
        return () => { cancelled = true; };
    }, [token, newTask.assignedToId, newTask.dueDate]);

    useEffect(() => {
        if (errorMessage) {
            const timer = setTimeout(() => {
                setErrorMessage(null);
            }, 20000);
            return () => clearTimeout(timer);
        }
    }, [errorMessage]);

    // Helper function to format date without timezone issues
    const formatDateForFilter = (date: Date | undefined): string => {
        if (!date) return '';
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    };

    const handleDateChange = (key: string, value: string) => {
        const newFilters = { ...filters, [key]: value };

        // Removed 30-day limit per request

        setFilters(newFilters);
    };

    const handleViewRelatedRecord = (task: Task) => {
        if (!task.relatedRecord) {
            toast.error('No linked record is available for this complaint.');
            return;
        }
        try {
            sessionStorage.setItem('nav.return.to', JSON.stringify({ page: 'complaints' }));
        } catch {}
        router.push(task.relatedRecord.href);
    };

    const fetchTasks = useCallback(async () => {
        if (!token) return;
        if (dateRangeInvalid) {
            setIsLoading(false);
            return;
        }

        setIsLoading(true);
        setErrorMessage(null);
        try {
            // GET /api/tasks/visible — all params optional. Backend scopes by JWT:
            // admin (ROLE_ADMIN / SCOPE_ALL_ZONES_ALL_MODULES) sees all,
            // manager sees own + direct-reports rollup, FE sees own.
            // assignedToEmployeeId omitted = no employee filter (admin "all" view).
            const assignedToEmployeeId = filters.employee && filters.employee !== '' && filters.employee !== 'all' ? filters.employee : undefined;
            const status = filters.status && filters.status !== '' && filters.status !== 'all' ? filters.status : undefined;
            const page = await tasksApi.getComplaintsPage(token, {
                    assignedToEmployeeId,
                    status,
                    priority: filters.priority || undefined,
                    q: filters.search?.trim() || undefined,
                    dueFrom: filters.startDate || undefined,
                    dueTo: filters.endDate || undefined,
                    page: currentPage,
                    size: pageSize,
                });
            const tasksArray = page.content.map(toComplaintTask).sort((a, b) => {
                const ta = new Date(b.dueDate || '').getTime();
                const tb = new Date(a.dueDate || '').getTime();
                if (Number.isNaN(ta) && Number.isNaN(tb)) return 0;
                if (Number.isNaN(ta)) return 1;
                if (Number.isNaN(tb)) return -1;
                return ta - tb;
            });
            setTasks(tasksArray);
            setFilteredTasks(tasksArray);
            setTotalPages(page.totalPages);
        } catch (error) {
            console.error('Error fetching tasks:', error);
            setTasks([]);
            setErrorMessage(error instanceof Error ? error.message : 'Failed to load complaints');
        } finally {
            setIsLoading(false);
        }
    }, [token, dateRangeInvalid, filters.employee, filters.priority, filters.status, filters.search, filters.startDate, filters.endDate, currentPage, pageSize]);

    const fetchEmployees = useCallback(async () => {
        if (!token) return;

        if (isManager && !userData?.employeeId) {
            setAllEmployees([]);
            setEmployeeLoadError('Your employee profile could not be identified. Please sign in again.');
            return;
        }

        setIsEmployeesLoading(true);
        setEmployeeLoadError(null);
        try {
            const data = await dashboardApi.getEmployees(
                token,
                isManager ? { managerId: userData!.employeeId } : {}
            );
            const sortedEmployees = sortBy(
                data.map((employee) => ({
                    id: employee.id,
                    employeeCode: employee.employeeCode,
                    firstName: employee.firstName,
                    lastName: employee.lastName,
                    role: employee.role,
                })),
                getEmployeeName
            );
            setAllEmployees(sortedEmployees);
        } catch (error) {
            console.error('Error fetching employees:', error);
            setAllEmployees([]);
            setEmployeeLoadError(error instanceof Error ? error.message : 'Failed to load employees');
        } finally {
            setIsEmployeesLoading(false);
        }
    }, [token, isManager, userData?.employeeId]);

    const fetchStores = useCallback(async (employeeId?: number, searchTerm: string = '') => {
        if (!token || !employeeId) return;
        
        setIsStoresLoading(true);
        try {
            const first = await RetailAPI.getAccounts(token, {
                ownerEmployeeId: employeeId,
                q: searchTerm || undefined,
                active: true,
                page: 0,
                size: 200,
            });
            const remaining = await Promise.all(
                Array.from({ length: Math.max(0, first.totalPages - 1) }, (_, index) =>
                    RetailAPI.getAccounts(token, {
                        ownerEmployeeId: employeeId,
                        q: searchTerm || undefined,
                        active: true,
                        page: index + 1,
                        size: first.size,
                    })
                )
            );
            const accounts = [first, ...remaining].flatMap((page) => page.content);
            setStores(accounts.map((account) => ({ id: account.id, storeName: account.accountName })));
        } catch (error) {
            console.error('Error fetching stores:', error);
            setStores([]);
        } finally {
            setIsStoresLoading(false);
        }
    }, [token]);

    // Hydrate filters on mount before fetching
    useEffect(() => {
        try {
            // Drop the stale v1 entry that persisted the old today-only default.
            sessionStorage.removeItem('complaints.filters.v1');
            const raw = sessionStorage.getItem(FILTER_STATE_KEY);
            if (raw) {
                const saved = JSON.parse(raw);
                if (saved?.filters) setFilters((prev) => {
                    const merged = { ...prev, ...saved.filters };
                    // Normalize legacy '' defaults to 'all' for shadcn Select values
                    for (const key of ['employee', 'priority', 'status'] as const) {
                        if (!merged[key] || merged[key] === '') merged[key] = 'all';
                    }
                    // Migrate legacy UI status labels to exact backend statuses
                    if (merged.status && merged.status !== 'all') merged.status = normalizeTaskStatus(merged.status);
                    if (merged.status === 'CANCELLED') merged.status = 'all';
                    return merged;
                });
                if (typeof saved?.currentPage === 'number') setCurrentPage(saved.currentPage);
                if (typeof saved?.pageSize === 'number') setPageSize(saved.pageSize);
            }
        } catch {}
        setIsFiltersHydrated(true);
    }, []);

    // Persist filters on change
    useEffect(() => {
        if (!isFiltersHydrated) return;
        try {
            sessionStorage.setItem(
                FILTER_STATE_KEY,
                JSON.stringify({ filters, currentPage, pageSize })
            );
        } catch {}
    }, [filters, currentPage, pageSize, isFiltersHydrated]);

    useEffect(() => {
        if (!isFiltersHydrated) return;
        fetchTasks();
    }, [fetchTasks, isFiltersHydrated]);

    // Reset to first page when filters change
    useEffect(() => {
        setCurrentPage(0);
    }, [filters]);

    useEffect(() => {
        fetchEmployees();
    }, [fetchEmployees]);

    // The new employee directory endpoint already applies the manager filter and
    // the logged-in user's access scope.
    const assignmentEmployees = allEmployees.filter(
        (employee) => getEmployeeRoleCategory(employee.role) !== 'admin'
    );

    // Remove automatic store fetching - now only fetches when dropdown is clicked

    const applyFilters = useCallback(() => {
        // The API helper filters the complete visible task set before pagination.
        setFilteredTasks(tasks);
        if (totalPages === 0) {
            if (currentPage !== 0) setCurrentPage(0);
        } else if (currentPage >= totalPages) {
            setCurrentPage(Math.max(0, totalPages - 1));
        }
    }, [tasks, totalPages, currentPage]);

    useEffect(() => {
        const directoryEmployees = allEmployees
            .filter((employee) => {
                const category = getEmployeeRoleCategory(employee.role);
                return category === 'field-officer' || category === 'regional-manager';
            })
            .map((employee) => ({
                id: employee.id,
                name: getEmployeeName(employee),
            }));

        setFilterEmployees(sortBy(directoryEmployees, 'name'));
    }, [allEmployees]);

    useEffect(() => {
        applyFilters();
    }, [applyFilters]);

    // Populate employee options for SearchableSelect
    useEffect(() => {
        const assignmentEmployees = allEmployees.filter(
            (employee) => getEmployeeRoleCategory(employee.role) !== 'admin'
        );
        const options = assignmentEmployees.map(emp => ({
            value: emp.id.toString(),
            label: getEmployeeName(emp)
        })).sort((a, b) => a.label.localeCompare(b.label));
        setEmployeeOptions(options);
    }, [allEmployees]);

    // Populate store options for SearchableSelect
    useEffect(() => {
        const options = stores.map(store => ({
            value: store.id.toString(),
            label: store.storeName
        })).sort((a, b) => a.label.localeCompare(b.label));
        setStoreOptions(options);
    }, [stores]);

    // Employee options for the desktop filter SearchableSelect (All + directory)
    const employeeFilterOptions = useMemo<SearchableOption[]>(
        () => [
            { value: 'all', label: 'All employees' },
            ...filterEmployees.map((employee) => ({
                value: employee.id.toString(),
                label: employee.name,
            })),
        ],
        [filterEmployees]
    );

    const createTask = async () => {
        if (!token) return;
        const assignedById = userData?.employeeId;
        if (!assignedById) {
            setErrorMessage('Unable to identify the logged-in employee. Please sign in again.');
            return;
        }
        
        setIsCreating(true);
        try {
            const taskToCreate = {
                taskTitle: newTask.taskTitle.trim(),
                taskDescription: newTask.taskDesciption.trim() || null,
                taskType: 'COMPLAINT',
                status: 'OPEN' as const,
                priority: priorityToApi(newTask.priority),
                assignedToEmployeeId: newTask.assignedToId,
                assignedByEmployeeId: assignedById,
                dueDate: newTask.dueDate,
                clientAccountId: newTask.storeId,
                visitActivityId: null,
            };

            await tasksApi.create(taskToCreate, token);
            await fetchTasks();

            setIsModalOpen(false);
            resetForm();
        } catch (error) {
            console.error('Error creating task:', error);
            setErrorMessage(error instanceof Error ? error.message : 'Failed to create complaint');
        } finally {
            setIsCreating(false);
        }
    };

    const handleStatusChange = (task: Task) => {
        setSelectedTask(task);
        setTaskToUpdate(task.id);
        setSelectedStatus(task.status);
        setIsStatusModalOpen(true);
    };

    const resetStatusModal = () => {
        setIsStatusModalOpen(false);
        setTaskToUpdate(null);
        setSelectedStatus('');
        setSelectedTask(null);
    };

    const requestCloseStatusModal = () => {
        if (!statusDraftIsDirty) {
            resetStatusModal();
            return;
        }
        // Hide the form first so only one modal is ever on screen, then confirm.
        // Selection state is preserved for Keep Editing.
        setIsStatusModalOpen(false);
        setConfirmTarget('status');
    };

    const requestCloseCreateModal = () => {
        if (!taskDraftIsDirty) {
            setIsModalOpen(false);
            resetForm();
            return;
        }
        // Hide the form first so only one modal is ever on screen, then confirm.
        // Form state is preserved for Keep Editing.
        setIsModalOpen(false);
        setConfirmTarget('create');
    };

    const confirmDiscardChanges = () => {
        if (confirmTarget === 'create') resetForm();
        else if (confirmTarget === 'status') resetStatusModal();
        setConfirmTarget(null);
    };

    const keepEditing = () => {
        // Reopen the hidden form with state intact
        if (confirmTarget === 'create') setIsModalOpen(true);
        else if (confirmTarget === 'status') setIsStatusModalOpen(true);
        setConfirmTarget(null);
    };

    const cancelComplaint = async (task: Task) => {
        if (!token || !canRemove || cancellationBlock(task.status) || cancellingId !== null ||
            updatingTaskFields.has(`${task.id}-status`)) return;
        setCancellingId(task.id);
        try {
            const confirmed = await confirmRemoval({
                title: "Cancel complaint?",
                description: `Complaint #${task.id} “${task.taskTitle || 'Untitled'}” will be marked cancelled. Its history will be kept.`,
                label: "Cancel complaint",
            });
            if (!confirmed) return;
            await tasksApi.delete(task.id, token);
            setTasks(current => current.filter(item => item.id !== task.id));
            await fetchTasks();
            toast.success('Complaint cancelled');
        } catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to cancel complaint';
            setErrorMessage(message);
            toast.error(message);
        } finally {
            setCancellingId(null);
        }
    };

    const confirmStatusUpdate = async () => {
        if (!token || taskToUpdate === null || !selectedTask || cancellationBlock(selectedTask.status)) return;
        if (selectedStatus === 'CANCELLED') {
            resetStatusModal();
            await cancelComplaint(selectedTask);
            return;
        }

        if (selectedTask && selectedStatus === selectedTask.status) {
            resetStatusModal();
            return;
        }
        
        try {
            await tasksApi.update(taskToUpdate, { status: normalizeTaskStatus(selectedStatus) }, token);
            setTasks((prevTasks) =>
                prevTasks.map((task) =>
                    task.id === taskToUpdate ? { ...task, status: selectedStatus } : task
                )
            );
            resetStatusModal();
        } catch (error) {
            console.error('Error updating task status:', error);
            setErrorMessage(error instanceof Error ? error.message : 'Failed to update complaint status');
        }
    };

    const updateTaskField = async (taskId: number, field: 'priority' | 'status', value: string) => {
        if (!token) return;

        const taskKey = `${taskId}-${field}`;
        if (updatingTaskFields.has(taskKey)) return;

        const originalTask = tasks.find((task) => task.id === taskId);
        if (!originalTask || originalTask[field] === value || cancellingId === taskId) return;
        if (field === 'status') {
            if (cancellationBlock(originalTask.status)) return;
            if (value === 'CANCELLED') return cancelComplaint(originalTask);
        }

        setUpdatingTaskFields((current) => new Set(current).add(taskKey));
        setErrorMessage(null);
        setTasks((current) => current.map((task) =>
            task.id === taskId ? { ...task, [field]: value } : task
        ));

        try {
            await tasksApi.update(
                taskId,
                field === 'priority'
                    ? { priority: priorityToApi(value) }
                    : { status: normalizeTaskStatus(value) },
                token,
            );

            toast.success(`${field === 'priority' ? 'Priority' : 'Status'} updated`, {
                duration: 3000,
            });
        } catch (updateError) {
            setTasks((current) => current.map((task) =>
                task.id === taskId ? { ...task, [field]: originalTask[field] } : task
            ));
            setErrorMessage(`Could not update ${field}. Please try again.`);
            toast.error(`Could not update ${field}`, {
                duration: 3000,
            });
            console.error(`Error updating task ${field}:`, updateError);
        } finally {
            setUpdatingTaskFields((current) => {
                const next = new Set(current);
                next.delete(taskKey);
                return next;
            });
        }
    };

    const handleFilterChange = (key: string, value: string) => {
        setFilters((prevFilters) => ({
            ...prevFilters,
            [key]: value,
        }));
    };

    // SearchableSelect handlers
    const handleEmployeeSelect = (value: string) => {
        if (!value) {
            setNewTask({
                ...newTask,
                assignedToId: 0,
                assignedToName: '',
                storeId: 0,
                storeName: ''
            });
            setStores([]);
            setSelectedStore([]);
            return;
        }

        const selectedEmp = assignmentEmployees.find(emp => emp.id.toString() === value);
        setNewTask({
            ...newTask,
            assignedToId: parseInt(value, 10),
            assignedToName: selectedEmp ? getEmployeeName(selectedEmp) : 'Unknown',
            storeId: 0,
            storeName: ''
        });
        setStores([]);
        setSelectedStore([]);
        fetchStores(parseInt(value, 10));
    };

    const handleStoreSelect = (values: string[]) => {
        setSelectedStore(values);
        if (values.length > 0) {
            const selectedStore = stores.find(store => store.id.toString() === values[0]);
            setNewTask({ 
                ...newTask, 
                storeId: parseInt(values[0]), 
                storeName: selectedStore ? selectedStore.storeName : 'Unknown'
            });
        } else {
            setNewTask({ 
                ...newTask, 
                storeId: 0, 
                storeName: ''
            });
        }
    };

    // Reset form function
    const resetForm = () => {
        setNewTask({
            id: 0,
            taskTitle: '',
            taskDesciption: '',
            dueDate: '',
            assignedToId: 0,
            assignedToName: '',
            assignedById: 0,
            status: 'OPEN',
            priority: 'low',
            category: 'Complaint',
            storeId: 0,
            storeName: '',
            storeCity: '',
            taskType: 'complaint'
        });
        setSelectedStore([]);
        setStores([]);
    };

    const paginatedTasks = useMemo(() => {
        // The API helper has already filtered the complete task set by type and
        // filters, then returned the requested page.
        return filteredTasks;
    }, [filteredTasks]);

    const getStatusInfo = (status: string): { icon: React.ReactNode; color: string } => {
        switch (normalizeTaskStatus(status)) {
            case 'OPEN':
                return { icon: <Clock className="w-4 h-4" />, color: 'bg-teal-100 text-teal-800' };
            case 'IN_PROGRESS':
                return { icon: <Loader className="w-4 h-4 animate-spin" />, color: 'bg-blue-100 text-blue-800' };
            case 'COMPLETED':
                return { icon: <CheckCircle className="w-4 h-4" />, color: 'bg-green-100 text-green-800' };
            case 'CANCELLED':
            default:
                return { icon: <AlertTriangle className="w-4 h-4" />, color: 'bg-gray-100 text-gray-800' };
        }
    };

  return (
        <div className="mx-auto w-full max-w-none py-4">
            <div className="mb-4 flex items-center justify-between gap-2">
                <div className="order-2 ml-auto flex items-center gap-2 lg:shrink-0">
                    <Button size="sm" className="h-9" onClick={() => setIsModalOpen(true)}>
                        <PlusCircle className="mr-2 h-4 w-4" /> New
                    </Button>
                </div>
                <div className="order-1 flex-shrink-0">
                    <Button variant="outline" size="sm" className="lg:hidden" onClick={() => setIsFilterDrawerOpen(true)}>
                        <Filter className="mr-2 h-4 w-4" />
                        Filters
                    </Button>
                </div>
                <div className="order-1 hidden min-w-0 flex-1 items-center gap-2 lg:flex">
                    <SearchableSelect
                        options={employeeFilterOptions}
                        value={filters.employee || 'all'}
                        onSelect={(option) => handleFilterChange('employee', option?.value ?? 'all')}
                        placeholder="All employees"
                        searchPlaceholder="Search employees..."
                        emptyMessage="No employees found"
                        triggerClassName="h-9 w-[160px] shrink-0 text-sm font-normal shadow-none"
                    />
                    <Select value={filters.priority} onValueChange={(value) => handleFilterChange('priority', value)}>
                        <SelectTrigger className="h-9 w-[130px] shrink-0 text-sm shadow-none">
                            <SelectValue placeholder="Filter by priority" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">All Priorities</SelectItem>
                            <SelectItem value="low">Low</SelectItem>
                            <SelectItem value="medium">Medium</SelectItem>
                            <SelectItem value="high">High</SelectItem>
                            <SelectItem value="urgent">Urgent</SelectItem>
                        </SelectContent>
                    </Select>
                    <Select value={filters.status} onValueChange={(value) => handleFilterChange('status', value)}>
                        <SelectTrigger className="h-9 w-[140px] shrink-0 text-sm shadow-none">
                            <SelectValue placeholder="Filter by status" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">All Statuses</SelectItem>
                            {complaintFilters.map((option) => (
                                <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <div className="flex shrink-0 items-center gap-2">
                    <div>
                        <Label htmlFor="startDate" className="sr-only">From date</Label>
                                <Popover modal={false} open={isStartDatePopoverOpen} onOpenChange={setIsStartDatePopoverOpen}>
                                    <PopoverTrigger asChild>
                                        <Button
                                            variant="outline"
                                            className={`h-9 w-[165px] justify-start gap-2 overflow-hidden px-3 text-left text-xs font-normal shadow-none ${!filters.startDate && 'text-muted-foreground'}`}
                                        >
                                            <CalendarIcon className="h-3.5 w-3.5 shrink-0" />
                                            <span className="shrink-0 text-muted-foreground">From</span>
                                            <span className="min-w-0 truncate text-foreground">
                                                {filters.startDate ? format(new Date(filters.startDate), 'MMM dd, yyyy') : 'Pick date'}
                                            </span>
                                        </Button>
                                    </PopoverTrigger>
                                    <PopoverContent className="w-auto p-0" align="start" side="bottom">
                                        <SpacedCalendar
                                            mode="single"
                                            selected={filters.startDate ? new Date(filters.startDate) : undefined}
                                            onSelect={(date) => {
                                                handleDateChange('startDate', formatDateForFilter(date));
                                                setIsStartDatePopoverOpen(false);
                                            }}
                                            initialFocus
                                        />
                                    </PopoverContent>
                                </Popover>
                    </div>
                    <div>
                        <Label htmlFor="endDate" className="sr-only">To date</Label>
                                <Popover modal={false} open={isEndDatePopoverOpen} onOpenChange={setIsEndDatePopoverOpen}>
                                    <PopoverTrigger asChild>
                                        <Button
                                            variant="outline"
                                            className={`h-9 w-[165px] justify-start gap-2 overflow-hidden px-3 text-left text-xs font-normal shadow-none ${!filters.endDate && 'text-muted-foreground'}`}
                                        >
                                            <CalendarIcon className="h-3.5 w-3.5 shrink-0" />
                                            <span className="shrink-0 text-muted-foreground">To</span>
                                            <span className="min-w-0 truncate text-foreground">
                                                {filters.endDate ? format(new Date(filters.endDate), 'MMM dd, yyyy') : 'Pick date'}
                                            </span>
                                        </Button>
                                    </PopoverTrigger>
                                    <PopoverContent className="w-auto p-0" align="start" side="bottom">
                                        <SpacedCalendar
                                            mode="single"
                                            selected={filters.endDate ? new Date(filters.endDate) : undefined}
                                            onSelect={(date) => {
                                                handleDateChange('endDate', formatDateForFilter(date));
                                                setIsEndDatePopoverOpen(false);
                                            }}
                                            initialFocus
                                        />
                                    </PopoverContent>
                                </Popover>
                    </div>
                    <DateRangeError fromDate={filters.startDate} toDate={filters.endDate} className="w-full" />
                    </div>
                </div>
            </div>

            <Dialog open={isModalOpen} onOpenChange={(open: boolean) => {
                if (open) setIsModalOpen(true);
                else requestCloseCreateModal();
            }}>
                <DialogContent className="sm:max-w-2xl">
                    <DialogHeader>
                        <DialogTitle>Create New Complaint</DialogTitle>
                        <DialogDescription>Fill in the details to create a new complaint.</DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-6 md:grid-cols-2">
                        <div className="grid content-start gap-4">
                            <p className="text-xs font-semibold capitalize tracking-wide text-muted-foreground">Details</p>
                                <div className="grid gap-2">
                                    <Label htmlFor="taskTitle">Complaint Title</Label>
                                    <Input
                                        id="taskTitle"
                                        placeholder="Enter complaint title"
                                        value={newTask.taskTitle}
                                        onChange={(e) => setNewTask({ ...newTask, taskTitle: e.target.value })}
                                    />
                                </div>
                                <div className="grid gap-2">
                                    <Label htmlFor="taskDesciption">Complaint Description</Label>
                                    <Textarea
                                        id="taskDesciption"
                                        placeholder="Enter complaint description"
                                        rows={4}
                                        value={newTask.taskDesciption}
                                        onChange={(e) => setNewTask({ ...newTask, taskDesciption: e.target.value })}
                                    />
                                </div>
                                <div className="grid gap-2">
                                    <Label htmlFor="dueDate">Due Date</Label>
                                    <Popover modal={false} open={isDatePopoverOpen} onOpenChange={setIsDatePopoverOpen}>
                                        <PopoverTrigger asChild>
                                            <Button
                                                variant="outline"
                                                className={`w-full justify-start text-left font-normal ${!newTask.dueDate && 'text-muted-foreground'}`}
                                            >
                                                <CalendarIcon className="mr-2 h-4 w-4" />
                                                {newTask.dueDate ? format(new Date(newTask.dueDate), 'MMM dd, yyyy') : <span>Pick a date</span>}
                                            </Button>
                                        </PopoverTrigger>
                                        <PopoverContent className="w-auto p-0" align="start" side="bottom">
                                            <SpacedCalendar
                                                mode="single"
                                                selected={newTask.dueDate ? new Date(newTask.dueDate) : undefined}
                                                onSelect={(date) => {
                                                    if (date) {
                                                        // Use local date format to avoid timezone issues
                                                        const year = date.getFullYear();
                                                        const month = String(date.getMonth() + 1).padStart(2, '0');
                                                        const day = String(date.getDate()).padStart(2, '0');
                                                        const dateString = `${year}-${month}-${day}`;
                                                        setNewTask({ ...newTask, dueDate: dateString });
                                                    } else {
                                                        setNewTask({ ...newTask, dueDate: '' });
                                                    }
                                                    setIsDatePopoverOpen(false);
                                                }}
                                                initialFocus
                                            />
                                        </PopoverContent>
                                    </Popover>
                                </div>
                                <div className="grid gap-2">
                                    <Label htmlFor="priority">Priority</Label>
                                    <Select value={newTask.priority} onValueChange={(value) => setNewTask({ ...newTask, priority: value })}>
                                        <SelectTrigger className="w-full">
                                            <SelectValue placeholder="Select a priority" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="low">Low</SelectItem>
                                            <SelectItem value="medium">Medium</SelectItem>
                                            <SelectItem value="high">High</SelectItem>
                                            <SelectItem value="urgent">Urgent</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                            </div>
                            <div className="grid content-start gap-4">
                                <p className="text-xs font-semibold capitalize tracking-wide text-muted-foreground">Assignment</p>
                                <div className="grid gap-2">
                                    <Label htmlFor="assignedToId">
                                        Assigned To {isManager && <span className="text-xs text-muted-foreground">(Direct Reports)</span>}
                                    </Label>
                                    <SearchableSelect
                                        options={employeeOptions}
                                        value={newTask.assignedToId ? String(newTask.assignedToId) : undefined}
                                        onSelect={(option) => handleEmployeeSelect(option?.value ?? '')}
                                        placeholder={
                                            isEmployeesLoading
                                                ? "Loading employees..."
                                                : employeeLoadError
                                                ? "Could not load employees"
                                                : employeeOptions.length === 0
                                                ? "No employees available"
                                                : "Select an employee"
                                        }
                                        searchPlaceholder="Search employees..."
                                        emptyMessage="No employees found"
                                        disabled={isEmployeesLoading || employeeOptions.length === 0}
                                        loading={isEmployeesLoading}
                                        triggerClassName="w-full"
                                    />
                                    {employeeLoadError && (
                                        <div className="flex items-center gap-2 text-sm text-destructive">
                                            <span>{employeeLoadError}</span>
                                            <Button type="button" variant="link" className="h-auto p-0 text-sm" onClick={() => void fetchEmployees()}>
                                                Retry
                                            </Button>
                                        </div>
                                    )}
                                </div>
                                <div className="grid gap-2">
                                    <Label htmlFor="storeId">Store</Label>
                                    <SearchableSelect
                                        options={storeOptions}
                                        value={selectedStore[0]}
                                        onSelect={(option) => handleStoreSelect(option ? [option.value] : [])}
                                        placeholder={
                                            isStoresLoading ? "Loading stores..." :
                                            !newTask.assignedToId ? "Select employee first" :
                                            "Select a store"
                                        }
                                        searchPlaceholder="Search stores..."
                                        emptyMessage="No matching stores found"
                                        disabled={!newTask.assignedToId}
                                        loading={isStoresLoading}
                                        allowClear
                                        triggerClassName="w-full"
                                    />
                                </div>
                                {newTask.assignedToId > 0 && newTask.dueDate !== '' && (
                                    <p className="text-xs text-muted-foreground">
                                        {dueTasksLoading ? 'Checking due tasks...' : dueTasks.length > 0 ? `${dueTasks.length} task(s) already due for this employee on ${newTask.dueDate}` : 'No tasks due on this date for selected employee'}
                                    </p>
                                )}
                            </div>
                        </div>
                        <DialogFooter className="mt-2 sm:justify-end">
                            <Button variant="outline" onClick={requestCloseCreateModal}>Cancel</Button>
                            <Button onClick={createTask} disabled={isCreating || !canCreateComplaint}>
                                {isCreating && <Loader className="mr-2 h-4 w-4 animate-spin" />}
                                {isCreating ? 'Creating...' : 'Create Complaint'}
                            </Button>
                        </DialogFooter>
                </DialogContent>
            </Dialog>

            {isLoading ? (
                <div className="flex justify-center items-center h-64">
                    <Loader className="w-8 h-8 animate-spin text-primary" />
                </div>
            ) : paginatedTasks.length === 0 ? (
                <div className="text-center py-10">
                    <AlertTriangle className="w-16 h-16 text-yellow-500 mx-auto mb-4" />
                    <p className="text-xl font-semibold">No complaints found.</p>
                    <p className="text-gray-500 mt-2">Try adjusting your filters or create a new complaint.</p>
                </div>
            ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    {paginatedTasks.map((task) => (
                            <div key={task.id}>
                                <Card className="relative h-full gap-0 overflow-visible border-border/70 py-0 shadow-sm transition-shadow hover:shadow-md">
                                    <CardHeader className="px-4 pb-2 pt-4">
                                        <div className="flex items-start justify-between gap-3">
                                            <CardTitle className="line-clamp-1 min-w-0 text-sm font-semibold leading-5">
                                                {task.taskTitle || 'Untitled Complaint'}
                                            </CardTitle>
                                            <DropdownMenu>
                                                <DropdownMenuTrigger asChild>
                                                    <Button variant="ghost" size="icon" className="-mr-2 -mt-1 h-7 w-7 shrink-0 text-muted-foreground" aria-label={`Actions for ${task.taskTitle || 'complaint'}`} title="Complaint actions">
                                                        <MoreHorizontal className="h-4 w-4" />
                                                    </Button>
                                                </DropdownMenuTrigger>
                                                <DropdownMenuContent align="end">
                                                    <DropdownMenuItem disabled={!task.relatedRecord} onClick={() => handleViewRelatedRecord(task)}>
                                                        <Building className="mr-2 h-4 w-4" /> {task.relatedRecord?.label || 'No linked record'}
                                                    </DropdownMenuItem>
                                                    {canRemove && <>
                                                        <DropdownMenuSeparator />
                                                        <DropdownMenuItem
                                                            disabled={!!cancellationBlock(task.status) || cancellingId !== null || updatingTaskFields.has(`${task.id}-status`)}
                                                            onSelect={() => void cancelComplaint(task)}
                                                            className="items-start text-destructive data-[disabled]:text-muted-foreground data-[disabled]:opacity-100"
                                                        >
                                                            <Trash2 className="mt-0.5 h-4 w-4" />
                                                            <span>
                                                                Cancel Complaint
                                                                {cancellationBlock(task.status) && (
                                                                    <span className="block text-xs">{cancellationBlock(task.status)}</span>
                                                                )}
                                                            </span>
                                                        </DropdownMenuItem>
                                                    </>}
                                                </DropdownMenuContent>
                                            </DropdownMenu>
                                        </div>
                                        <div className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-foreground">
                                            <Building className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                                            <span className="truncate">{task.storeName || 'No store assigned'}</span>
                                        </div>
                                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                            {task.storeCity && (
                                                <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-[10px] text-muted-foreground">
                                                    <MapPin className="h-3 w-3" />
                                                    {task.storeCity}
                                                </span>
                                            )}
                                        </div>
                                    </CardHeader>
                                    <CardContent className="space-y-3 px-4 pb-4 pt-1">
                                        {task.taskDesciption?.trim() && (
                                            <p className="line-clamp-2 text-xs leading-5 text-muted-foreground">
                                                {task.taskDesciption}
                                            </p>
                                        )}
                                        <div className="flex items-center justify-between gap-3 rounded-lg border border-border/70 bg-muted/20 px-3 py-2 text-xs">
                                            <div className="flex min-w-0 items-center gap-1.5">
                                                <User className="h-3.5 w-3.5 shrink-0 text-primary" />
                                                <span className="truncate font-medium text-foreground">
                                                    {task.assignedToName || 'Unassigned'}
                                                </span>
                                            </div>
                                            <div className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
                                                <CalendarIcon2 className="h-3.5 w-3.5" />
                                                <span>
                                                    {task.dueDate
                                                        ? format(new Date(task.dueDate), 'MMM dd, yyyy')
                                                        : 'No due date'}
                                                </span>
                                            </div>
                                        </div>
                                        <div className="grid grid-cols-2 gap-2">
                                            <div className="min-w-0 space-y-1">
                                                <p className="text-[10px] font-semibold capitalize tracking-wide text-muted-foreground">Priority</p>
                                                <Select
                                                    value={task.priority?.toLowerCase() || 'low'}
                                                    onValueChange={(value) => updateTaskField(task.id, 'priority', value)}
                                                    disabled={cancellingId === task.id || updatingTaskFields.has(`${task.id}-priority`)}
                                                >
                                                    <SelectTrigger className="h-9 w-full border-emerald-200 bg-emerald-50 px-3 text-xs font-medium capitalize text-emerald-800 shadow-none dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300">
                                                        <SelectValue placeholder="Priority" />
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        <SelectItem value="low">Low</SelectItem>
                                                        <SelectItem value="medium">Medium</SelectItem>
                                                        <SelectItem value="high">High</SelectItem>
                                                        <SelectItem value="urgent">Urgent</SelectItem>
                                                    </SelectContent>
                                                </Select>
                                            </div>
                                            <div className="min-w-0 space-y-1">
                                                <p className="text-[10px] font-semibold capitalize tracking-wide text-muted-foreground">Status</p>
                                                <Select
                                                    value={task.status}
                                                    onValueChange={(value) => updateTaskField(task.id, 'status', value)}
                                                    disabled={!!cancellationBlock(task.status) || cancellingId === task.id || updatingTaskFields.has(`${task.id}-status`)}
                                                >
                                                    <SelectTrigger className={`h-9 w-full px-3 text-xs font-medium shadow-none ${getStatusInfo(task.status).color}`}>
                                                        <SelectValue placeholder="Status" />
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        {statusOptions.map((status) => (
                                                            <SelectItem key={status} value={status}>{statusLabel(status)}</SelectItem>
                                                        ))}
                                                    </SelectContent>
                                                </Select>
                                            </div>
                                        </div>
                                        <Button type="button" variant="outline" size="sm" className="h-8 w-full text-xs" onClick={() => setImageTask(task)}>
                                            <ImageIcon className="mr-1.5 h-3.5 w-3.5" />View images
                                        </Button>
                                    </CardContent>
                                </Card>
                            </div>
                        ))}
                </div>
            )}

            {/* Pagination Controls */}
            {totalPages > 1 && (
                <div className="flex items-center justify-between mt-4">
                    <div className="flex items-center space-x-2">
                        <Label htmlFor="pageSize">Rows per page:</Label>
                        <Select value={pageSize.toString()} onValueChange={(value) => setPageSize(parseInt(value))}>
                            <SelectTrigger className="w-20">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="10">10</SelectItem>
                                <SelectItem value="25">25</SelectItem>
                                <SelectItem value="50">50</SelectItem>
                                <SelectItem value="100">100</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="flex items-center space-x-2">
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setCurrentPage(Math.max(0, currentPage - 1))}
                            disabled={currentPage === 0}
                        >
                            <ChevronLeft className="h-4 w-4" />
                            Previous
                        </Button>
                        <span className="text-sm text-muted-foreground">
                            Page {currentPage + 1} of {totalPages}
                        </span>
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setCurrentPage(Math.min(totalPages - 1, currentPage + 1))}
                            disabled={currentPage >= totalPages - 1}
                        >
                            Next
                            <ChevronRight className="h-4 w-4" />
                        </Button>
                    </div>
                </div>
            )}

            <Dialog open={imageTask !== null} onOpenChange={(open) => { if (!open) setImageTask(null); }}>
                <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
                    <DialogHeader>
                        <DialogTitle>Complaint images</DialogTitle>
                        <DialogDescription className="break-words">{imageTask?.taskTitle || 'Images attached to this complaint.'}</DialogDescription>
                    </DialogHeader>
                    {imageTask && <TaskImages key={imageTask.id} taskId={imageTask.id} />}
                </DialogContent>
            </Dialog>

            {/* Status Update Modal */}
            <Dialog
                open={isStatusModalOpen}
                onOpenChange={(open) => {
                    if (open) {
                        setIsStatusModalOpen(true);
                    } else {
                        requestCloseStatusModal();
                    }
                }}
            >
                <DialogContent className="sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>Change Status</DialogTitle>
                        <DialogDescription>
                            Update the workflow state for{" "}
                            <strong>{selectedTask?.taskTitle || "this complaint"}</strong>.
                        </DialogDescription>
                    </DialogHeader>
                    {selectedTask && (
                        <div className="space-y-6">
                            <div className="space-y-3 rounded-xl border border-border/60 bg-muted/30 p-4">
                                <div>
                                    <p className="text-xs font-semibold capitalize tracking-wide text-muted-foreground">Complaint</p>
                                    <p className="text-lg font-semibold text-card-foreground">
                                        {selectedTask.taskTitle || "Untitled Complaint"}
                                    </p>
                                    <p className="text-sm text-muted-foreground">{selectedTask.storeName}</p>
                                </div>
                                <div className="grid grid-cols-2 gap-4 text-sm">
                                    <div>
                                        <p className="text-xs capitalize text-muted-foreground">Assigned To</p>
                                        <p className="font-semibold text-card-foreground">{selectedTask.assignedToName}</p>
                                    </div>
                                    <div>
                                        <p className="text-xs capitalize text-muted-foreground">Due Date</p>
                                        <p className="font-semibold text-card-foreground">
                                            {selectedTask.dueDate ? format(new Date(selectedTask.dueDate), 'MMM dd, yyyy') : 'Not set'}
                                        </p>
                                    </div>
                                </div>
                                    <div className="flex items-center gap-2">
                                        <p className="text-xs capitalize text-muted-foreground">Current Status</p>
                                        <Badge variant="secondary" className="text-xs">
                                            {statusLabel(selectedTask.status)}
                                        </Badge>
                                    </div>
                            </div>

                            <div className="space-y-2">
                                <Label htmlFor="complaint-status">New Status</Label>
                                <Select value={selectedStatus} onValueChange={setSelectedStatus}>
                                    <SelectTrigger id="complaint-status" className="w-full">
                                        <SelectValue placeholder="Select new status" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {statusOptions.map((status) => (
                                            <SelectItem key={status} value={status}>
                                                {statusLabel(status)}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>

                            <div className="flex justify-end gap-3">
                                <Button variant="outline" onClick={requestCloseStatusModal}>
                                    Cancel
                                </Button>
                                <Button
                                    onClick={confirmStatusUpdate}
                                    disabled={!selectedStatus || selectedStatus === selectedTask.status}
                                >
                                    Update Status
                                </Button>
                            </div>
                        </div>
                    )}
                </DialogContent>
            </Dialog>

            {/* Discard confirmation — only modal on screen (form is hidden, state preserved) */}
            <Dialog open={confirmTarget !== null} onOpenChange={(open) => { if (!open) keepEditing(); }}>
                <DialogContent showCloseButton={false} className="sm:max-w-md">
                    <DialogHeader className="gap-3">
                        <div className="flex h-11 w-11 items-center justify-center rounded-full bg-destructive/10 text-destructive">
                            <AlertTriangle className="h-5 w-5" />
                        </div>
                        <DialogTitle>Unsaved changes</DialogTitle>
                        <DialogDescription className="leading-relaxed">
                            You have unsaved changes. If you leave, your changes will be lost. Leave without saving?
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter className="mt-2 sm:justify-end">
                        <Button variant="outline" onClick={keepEditing}>
                            Keep Editing
                        </Button>
                        <Button onClick={confirmDiscardChanges}>
                            Discard Changes
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Mobile Filter Sheet */}
            <Sheet open={isFilterDrawerOpen} onOpenChange={setIsFilterDrawerOpen}>
                <SheetContent side="right" className="w-[300px] sm:w-[400px]">
                    <SheetHeader>
                        <SheetTitle>Filter Complaints</SheetTitle>
                    </SheetHeader>
                    <div className="space-y-6 py-4">
                        {/* Employee Filter */}
                        <div className="space-y-2">
                            <Label className="text-sm font-medium">Employee</Label>
                            <Select value={filters.employee} onValueChange={(value) => handleFilterChange('employee', value)}>
                                <SelectTrigger>
                                    <SelectValue placeholder="All employees" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">All employees</SelectItem>
                                    {filterEmployees.map((employee) => (
                                        <SelectItem key={employee.id} value={employee.id.toString()}>
                                            {employee.name}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>

                        {/* Priority Filter */}
                        <div className="space-y-2">
                            <Label className="text-sm font-medium">Priority</Label>
                            <Select value={filters.priority} onValueChange={(value) => handleFilterChange('priority', value)}>
                                <SelectTrigger>
                                    <SelectValue placeholder="Filter by priority" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">All Priorities</SelectItem>
                                    <SelectItem value="low">Low</SelectItem>
                                    <SelectItem value="medium">Medium</SelectItem>
                                    <SelectItem value="high">High</SelectItem>
                                    <SelectItem value="urgent">Urgent</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>

                        {/* Status Filter */}
                        <div className="space-y-2">
                            <Label className="text-sm font-medium">Status</Label>
                            <Select value={filters.status} onValueChange={(value) => handleFilterChange('status', value)}>
                                <SelectTrigger>
                                    <SelectValue placeholder="Filter by status" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">All Statuses</SelectItem>
                                    {complaintFilters.map((option) => (
                                        <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>

                        {/* Date filters apply to every role; access scope comes from the backend token. */}
                        <>
                                <div className="space-y-2">
                                    <Label className="text-sm font-medium">Start Date</Label>
                                    <Popover modal={false} open={isFilterStartDatePopoverOpen} onOpenChange={setIsFilterStartDatePopoverOpen}>
                                        <PopoverTrigger asChild>
                                            <Button
                                                variant="outline"
                                                className={`w-full justify-start text-left font-normal ${!filters.startDate && 'text-muted-foreground'}`}
                                            >
                                                <CalendarIcon className="mr-2 h-4 w-4" />
                                                {filters.startDate ? format(new Date(filters.startDate), 'MMM dd, yyyy') : <span>Pick start date</span>}
                                            </Button>
                                        </PopoverTrigger>
                                        <PopoverContent className="w-auto p-0" align="start" side="bottom">
                                            <SpacedCalendar
                                                mode="single"
                                                selected={filters.startDate ? new Date(filters.startDate) : undefined}
                                                onSelect={(date) => {
                                                    handleDateChange('startDate', formatDateForFilter(date));
                                                    setIsFilterStartDatePopoverOpen(false);
                                                }}
                                                initialFocus
                                            />
                                        </PopoverContent>
                                    </Popover>
                                </div>

                                <div className="space-y-2">
                                    <Label className="text-sm font-medium">End Date</Label>
                                    <Popover modal={false} open={isFilterEndDatePopoverOpen} onOpenChange={setIsFilterEndDatePopoverOpen}>
                                        <PopoverTrigger asChild>
                                            <Button
                                                variant="outline"
                                                className={`w-full justify-start text-left font-normal ${!filters.endDate && 'text-muted-foreground'}`}
                                            >
                                                <CalendarIcon className="mr-2 h-4 w-4" />
                                                {filters.endDate ? format(new Date(filters.endDate), 'MMM dd, yyyy') : <span>Pick end date</span>}
                                            </Button>
                                        </PopoverTrigger>
                                        <PopoverContent className="w-auto p-0" align="start" side="bottom">
                                            <SpacedCalendar
                                                mode="single"
                                                selected={filters.endDate ? new Date(filters.endDate) : undefined}
                                                onSelect={(date) => {
                                                    handleDateChange('endDate', formatDateForFilter(date));
                                                    setIsFilterEndDatePopoverOpen(false);
                                                }}
                                                initialFocus
                                            />
                                        </PopoverContent>
                                    </Popover>
                                </div>
                                <DateRangeError fromDate={filters.startDate} toDate={filters.endDate} className="col-span-full" />
                        </>
                    </div>
                    <SheetFooter className="flex gap-2">
                        <Button variant="outline" onClick={() => {
                            setFilters({
                                search: '',
                                employee: 'all',
                                priority: 'all',
                                status: 'all',
                                startDate: '',
                                endDate: ''
                            });
                        }}>
                            Clear All
                        </Button>
                        <Button onClick={() => setIsFilterDrawerOpen(false)} disabled={dateRangeInvalid}>
                            Apply Filters
                        </Button>
                    </SheetFooter>
                </SheetContent>
            </Sheet>
        </div>
    );
};

export default Complaints;
