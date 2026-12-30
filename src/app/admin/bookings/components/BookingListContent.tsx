"use client";
import DataTable from "@/components/table/DataTable";
import Swal from "sweetalert2";
import TablePagination from "@/components/table/TablePagination";
import Icon from "@/components/wrappers/Icon";
import {
  ColumnDef,
  createColumnHelper,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  getFilteredRowModel,
  SortingState,
  Row as TableRow,
  Table as TableType,
  useReactTable,
} from "@tanstack/react-table";
import Link from "next/link";
import React, { useMemo, useEffect, useState } from "react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  CardFooter,
  Col,
  Dropdown,
  Row,
  Form,
  FormSelect,
  Modal,
  OverlayTrigger,
  Tooltip
} from "react-bootstrap";
import { useAppDispatch, useAppSelector } from "@/redux/hooks";
import {
  fetchBookings,
  deleteBooking,
  cancelBooking,
  resendBookingInvoice,
  Booking
} from "@/redux/slices/admin/bookingSlice";
import { InvoiceTemplate } from "@/app/(frontEnd)/profile/components/InvoiceTemplate";
import { resolveAccommodationCharges } from "@/utils/accommodation";
import html2canvas from "html2canvas";
import jsPDF from "jspdf";
import toast from "react-hot-toast";
import { useAccess } from "@/hooks/useAccess";
import dayjs from "dayjs";
import BookingDetailsModal from "./BookingDetailsModal";

const BookingListContent: React.FC = () => {
  const dispatch = useAppDispatch();
  const { bookings, loading, error } = useAppSelector((state) => state.bookings);
  const { read: canRead, write: canWrite, delete: canDelete, export: canExport } = useAccess("Bookings");

  // Filtering state
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");

  const [sorting, setSorting] = useState<SortingState>([]);
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 10 });
  const [selectedRowIds, setSelectedRowIds] = useState<Record<string, boolean>>({});
  
  const [selectedBooking, setSelectedBooking] = useState<Booking | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [cancelTargetBooking, setCancelTargetBooking] = useState<Booking | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelTransactionNumber, setCancelTransactionNumber] = useState("");
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [downloadingTxn, setDownloadingTxn] = useState<any>(null);

  const openCancelModal = (booking: Booking) => {
    setCancelTargetBooking(booking);
    setCancelReason("");
    setCancelTransactionNumber("");
    setCancelError(null);
  };

  const closeCancelModal = () => {
    if (isCancelling) return;
    setCancelTargetBooking(null);
    setCancelReason("");
    setCancelTransactionNumber("");
    setCancelError(null);
  };

  const handleSubmitCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTargetBooking) return;

    const amount = Number(cancelTargetBooking.totalAmount || 0);
    const trimmedReason = cancelReason.trim();
    const trimmedTxn = cancelTransactionNumber.trim();

    if (amount > 0 && !trimmedTxn) {
      setCancelError("Transaction number is required.");
      return;
    }
    if (!trimmedReason) {
      setCancelError("Cancel reason is required.");
      return;
    }

    setCancelError(null);
    setIsCancelling(true);
    try {
      await dispatch(
        cancelBooking({
          id: cancelTargetBooking._id,
          cancelReason: trimmedReason,
          ...(amount > 0 ? { transactionNumber: trimmedTxn } : {}),
        })
      ).unwrap();
      toast.success("Booking canceled successfully.");
      setCancelTargetBooking(null);
      setCancelReason("");
      setCancelTransactionNumber("");
    } catch (err: any) {
      const msg = typeof err === "string" ? err : err?.message || "Failed to cancel booking.";
      setCancelError(msg);
      toast.error(msg);
    } finally {
      setIsCancelling(false);
    }
  };

  const handleResendInvoice = async (booking: Booking) => {
    setResendingId(booking._id);
    try {
      const token = typeof window !== "undefined" ? localStorage.getItem('token') || sessionStorage.getItem('token') : null;
      
      // Fetch full booking to ensure complete billingInfo & userId
      let fullBooking = booking;
      try {
        const bRes = await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api'}/admin/bookings/${booking._id}`, {
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          }
        });
        if (bRes.ok) {
          const bData = await bRes.json();
          if (bData.data) fullBooking = bData.data;
        }
      } catch (bErr) {
        console.warn("Could not fetch full booking details for resend invoice:", bErr);
      }

      // Fetch transaction to get real transactionRef
      let matchedTxn: any = null;
      try {
        const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api'}/admin/transactions`, {
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          }
        });
        if (res.ok) {
          const data = await res.json();
          const allTxns = data.data || [];
          matchedTxn = allTxns.find((t: any) => t.bookingId?._id === (fullBooking._id || (fullBooking as any).id) || t.bookingId === (fullBooking._id || (fullBooking as any).id));
        }
      } catch (txErr) {
        console.warn("Could not fetch transactions for resend invoice:", txErr);
      }
      
      const rawTickets = Array.isArray(fullBooking.tickets) ? fullBooking.tickets : [];
      const bInfo = fullBooking.billingInfo || {};
      const uInfo = (fullBooking.userId && typeof fullBooking.userId === 'object') ? fullBooking.userId : {};
      
      const resolvedName = [bInfo.firstName, bInfo.lastName].filter(Boolean).join(' ').trim() || 
        uInfo.name || uInfo.fullName || 
        [uInfo.firstName, uInfo.lastName].filter(Boolean).join(' ').trim() || 
        rawTickets[0]?.attendees?.[0]?.name || "";
      const resolvedEmail = bInfo.email || uInfo.email || "";
      const resolvedPhone = bInfo.phone || uInfo.mobile || uInfo.phone || "";
      const resolvedMemberId = uInfo.memberId || (bInfo as any).memberId || "";

      const resolvedAccommodation = resolveAccommodationCharges(
        (fullBooking as any).accommodationCharges || matchedTxn?.accommodationCharges,
        fullBooking.totalAmount,
        rawTickets
      );

      const provisionalTxn = {
        id: fullBooking._id || (fullBooking as any).id,
        transactionRef: matchedTxn?.transactionRef || (fullBooking as any).transactionRef || "N/A",
        date: dayjs(fullBooking.createdAt).format('DD MMM YYYY, hh:mm A'),
        description: `Booking for ${fullBooking.eventId?.title || 'Event'}`,
        paymentMethod: fullBooking.paymentMethod || "N/A",
        amount: `₹ ${fullBooking.totalAmount}`,
        status: fullBooking.paymentStatus,
        type: "Event",
        eventName: fullBooking.eventId?.title || 'Event',
        eventStartDate: fullBooking.eventId?.startDate || (booking as any).eventId?.startDate || null,
        includeAccommodation: Boolean((fullBooking as any).includeAccommodation || resolvedAccommodation > 0),
        accommodationCharges: resolvedAccommodation,
        billingInfo: fullBooking.billingInfo,
        tickets: rawTickets.flatMap((t: any) => {
          const attList = Array.isArray(t?.attendees) ? t.attendees : [];
          const regularAttendees = attList.filter((a: any) => !(t.ticketName && (t.ticketName.includes('(Under') || t.ticketName.includes('(Aged'))));
          const freeAttendees = attList.filter((a: any) => (t.ticketName && (t.ticketName.includes('(Under') || t.ticketName.includes('(Aged'))));
          const items = [];
          if (regularAttendees.length > 0) {
            items.push({
              name: t.ticketName?.replace(/\s*\((Under|Aged)[^)]*\)/gi, '') || "Event Ticket",
              quantity: regularAttendees.length,
              unitPrice: `₹ ${Number(t.price || 0).toFixed(2)}`,
              totalPrice: `₹ ${Number((t.price || 0) * regularAttendees.length).toFixed(2)}`
            });
          }
          if (freeAttendees.length > 0) {
            items.push({
              name: t.ticketName || "Event Ticket",
              quantity: freeAttendees.length,
              unitPrice: `₹ 0.00`,
              totalPrice: `₹ 0.00`
            });
          }
          if (items.length === 0) {
            items.push({
              name: t.ticketName || "Event Ticket",
              quantity: t.quantity || 1,
              unitPrice: `₹ ${Number(t.price || 0).toFixed(2)}`,
              totalPrice: `₹ ${Number((t.price || 0) * (t.quantity || 1)).toFixed(2)}`
            });
          }
          return items;
        }),
        quantity: rawTickets.reduce((sum: number, t: any) => sum + (t.quantity || 0), 0),
        unitPrice: `₹ ${fullBooking.totalAmount}`,
        user: {
          name: resolvedName,
          firstName: bInfo.firstName || uInfo.firstName || "",
          lastName: bInfo.lastName || uInfo.lastName || "",
          email: resolvedEmail,
          phone: resolvedPhone,
          memberId: resolvedMemberId
        }
      };

      setDownloadingTxn(provisionalTxn);

      setTimeout(async () => {
        let pdfBase64: string | undefined;
        const element = document.getElementById(`admin-booking-list-invoice-template-${provisionalTxn.id}`);
        if (element) {
          try {
            const canvas = await html2canvas(element, { scale: 2, useCORS: true, allowTaint: true, windowWidth: 800 });
            const imgData = canvas.toDataURL("image/jpeg", 0.85);
            const pdf = new jsPDF("p", "mm", "a4");
            const pdfWidth = pdf.internal.pageSize.getWidth();
            const pdfHeight = (canvas.height * pdfWidth) / canvas.width;

            pdf.addImage(imgData, "JPEG", 0, 0, pdfWidth, pdfHeight, undefined, "FAST");
            pdfBase64 = pdf.output("datauristring");
          } catch (captureErr) {
            console.warn("Could not capture list invoice template, falling back to backend PDF:", captureErr);
          }
        }
        try {
          await dispatch(resendBookingInvoice({ id: booking._id, pdfBase64 })).unwrap();
          toast.success('Invoice resent successfully');
        } catch (error: any) {
          toast.error(error?.message || error || 'Failed to resend invoice');
        } finally {
          setResendingId(null);
          setDownloadingTxn(null);
        }
      }, 500);

    } catch (error: any) {
      toast.error(error?.message || error || 'Failed to process invoice resend');
      setResendingId(null);
    }
  };

  useEffect(() => {
    if (canRead) {
      dispatch(fetchBookings());
    }
  }, [dispatch, canRead]);

  const handleDelete = (id: string) => {
    Swal.fire({
      title: "Are you sure?",
      text: "You will not be able to recover this booking!",
      icon: "warning",
      showCancelButton: true,
      confirmButtonColor: "#3085d6",
      cancelButtonColor: "#d33",
      confirmButtonText: "Yes, delete it!",
    }).then((result) => {
      if (result.isConfirmed) {
        dispatch(deleteBooking(id))
          .unwrap()
          .then(() => {
            Swal.fire("Deleted!", "The booking has been deleted.", "success");
            setSelectedRowIds({});
          })
          .catch((err) => {
            Swal.fire("Error!", err || "Failed to delete booking.", "error");
          });
      }
    });
  };

  const handleConfirmBulkDelete = () => {
    const selectedIds = Object.keys(selectedRowIds);
    if (selectedIds.length === 0) return;

    Swal.fire({
      title: "Delete Selected Bookings?",
      text: `Are you sure you want to delete ${selectedIds.length} booking${selectedIds.length > 1 ? "s" : ""}? This action cannot be undone.`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonColor: "#d33",
      cancelButtonColor: "#6c757d",
      confirmButtonText: "Yes, Delete!",
      cancelButtonText: "Cancel",
      reverseButtons: true,
    }).then(async (result) => {
      if (result.isConfirmed) {
        let deletedCount = 0;
        for (const id of selectedIds) {
          try {
            await dispatch(deleteBooking(id)).unwrap();
            deletedCount++;
          } catch (err) {
            console.error(err);
          }
        }
        
        setSelectedRowIds({});
        Swal.fire({
          title: "Deleted!",
          text: `${deletedCount} booking${deletedCount > 1 ? "s have" : " has"} been deleted.`,
          icon: "success",
          timer: 1200,
          showConfirmButton: false,
        });
      }
    });
  };

  const columnHelper = createColumnHelper<Booking>();

  const columns: ColumnDef<Booking, any>[] = useMemo(
    () => [
      columnHelper.display({
        id: "selection",
        header: ({ table }: { table: TableType<Booking> }) => (
          <input
            type="checkbox"
            className="form-check-input form-check-input-light fs-14"
            checked={table.getIsAllRowsSelected()}
            onChange={table.getToggleAllRowsSelectedHandler()}
          />
        ),
        cell: ({ row }: { row: TableRow<Booking> }) => {
          return (
            <input
              type="checkbox"
              className="form-check-input form-check-input-light fs-14"
              checked={row.getIsSelected()}
              disabled={!row.getCanSelect()}
              onChange={row.getToggleSelectedHandler()}
            />
          );
        },
        enableSorting: false,
        enableColumnFilter: false,
      }),
      columnHelper.accessor("_id", {
        header: "ID & Date",
        cell: (info) => (
          <div>
            <div className="fw-bold text-dark">#{info.getValue().substring(info.getValue().length - 4).toUpperCase()}</div>
            <div className="text-muted small">{dayjs(info.row.original.createdAt).format("MMM DD, YYYY")}</div>
            <div className="text-muted small">{dayjs(info.row.original.createdAt).format("hh:mm A")}</div>
          </div>
        ),
      }),
      columnHelper.accessor((row) => row.billingInfo?.firstName, {
        id: "name",
        header: "Name",
        cell: (info) => (
          <div className="fw-medium">
            {info.row.original.billingInfo?.firstName} {info.row.original.billingInfo?.lastName || ""}
          </div>
        ),
      }),
      columnHelper.accessor((row) => row.billingInfo?.email, {
        id: "email",
        header: "Email",
        cell: (info) => info.getValue() || "-",
      }),
      columnHelper.accessor((row) => row.tickets, {
        id: "passes",
        header: "Passes",
        cell: (info) => {
          const totalTickets = info.getValue().reduce((sum: number, t: any) => sum + t.quantity, 0);
          return <span className="fw-medium">{totalTickets}</span>;
        },
      }),
      columnHelper.accessor("paymentMethod", {
        header: "Payment",
        cell: (info) => info.getValue() || "-",
      }),
      columnHelper.accessor("totalAmount", {
        header: "Amount",
        cell: (info) => (
          <span className="fw-bold text-dark">
            ₹{info.getValue().toLocaleString(undefined, { minimumFractionDigits: 2 })}
          </span>
        ),
      }),
      columnHelper.accessor("paymentStatus", {
        header: "Status",
        cell: (info) => {
          const isCancelled = info.row.original.bookingStatus === "Cancelled";
          const status = isCancelled ? "Canceled" : info.getValue();
          let color = "secondary";
          if (!isCancelled && (status === "Completed" || status === "Free")) color = "success";
          if (!isCancelled && status === "Pending") color = "warning";
          if (isCancelled || status === "Failed") color = "danger";
          return (
            <Badge bg={color} className="rounded-pill px-3 py-2 fw-medium d-flex align-items-center" style={{ width: 'fit-content' }}>
              <div
                style={{
                  width: "8px",
                  height: "8px",
                  borderRadius: "50%",
                  backgroundColor: "white",
                  marginRight: "8px",
                  opacity: 0.8
                }}
              />
              {status}
            </Badge>
          );
        },
      }),
      columnHelper.display({
        id: "action",
        header: "Action",
        cell: (info) => {
          const isCancelled = info.row.original.bookingStatus === "Cancelled";
          return (
            <div className="d-flex align-items-center gap-2">
              <OverlayTrigger placement="top" overlay={<Tooltip>View Details</Tooltip>}>
                <Button variant="light" size="sm" className="btn-icon" onClick={() => {
                  setSelectedBooking(info.row.original);
                  setShowModal(true);
                }}>
                  <Icon icon="eye" className="fs-16" />
                </Button>
              </OverlayTrigger>

              {canWrite && !info.row.original.hasUsedTickets && !isCancelled && (
                <OverlayTrigger placement="top" overlay={<Tooltip>Edit</Tooltip>}>
                  <Link href={`/admin/bookings/edit?id=${info.row.original._id}`}>
                    <Button variant="light" size="sm" className="btn-icon">
                      <Icon icon="square-pen" className="fs-16 text-secondary" />
                    </Button>
                  </Link>
                </OverlayTrigger>
              )}

              {!isCancelled && (
                <Dropdown>
                  <Dropdown.Toggle variant="light" size="sm" className="btn-icon hide-arrow">
                    <Icon icon="more-horizontal" className="fs-16" />
                  </Dropdown.Toggle>
                  <Dropdown.Menu align="end" className="shadow-sm border-0">
                    <Dropdown.Item onClick={() => handleResendInvoice(info.row.original)} disabled={resendingId === info.row.original._id}>
                      <Icon icon="mail" className="fs-14 me-2 text-muted" />
                      {resendingId === info.row.original._id ? 'Sending...' : 'Resend Invoice'}
                    </Dropdown.Item>
                    {canWrite && !info.row.original.hasUsedTickets && (
                      <Dropdown.Item className="text-danger" onClick={() => openCancelModal(info.row.original)}>
                        <Icon icon="x-circle" className="fs-14 me-2" /> Cancel
                      </Dropdown.Item>
                    )}
                    {canDelete && !info.row.original.hasUsedTickets && (
                      <>
                        <Dropdown.Divider />
                        <Dropdown.Item className="text-danger" onClick={() => handleDelete(info.row.original._id)}>
                          <Icon icon="trash" className="fs-14 me-2" /> Delete
                        </Dropdown.Item>
                      </>
                    )}
                  </Dropdown.Menu>
                </Dropdown>
              )}
            </div>
          );
        },
      }),
    ],
    [canWrite, canDelete, resendingId]
  );

  const filteredBookings = useMemo(() => {
    return bookings.filter(b => {
      const matchesSearch = b.billingInfo?.firstName?.toLowerCase().includes(searchTerm.toLowerCase()) ||
                            b.billingInfo?.email?.toLowerCase().includes(searchTerm.toLowerCase());
      const matchesStatus =
        statusFilter === "All" ||
        (statusFilter === "Canceled"
          ? b.bookingStatus === "Cancelled"
          : b.bookingStatus !== "Cancelled" && b.paymentStatus === statusFilter);
      return matchesSearch && matchesStatus;
    });
  }, [bookings, searchTerm, statusFilter]);

  const table = useReactTable({
    data: filteredBookings,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getRowId: (row) => row._id || (row as any).id,
    onSortingChange: setSorting,
    onPaginationChange: setPagination,
    onRowSelectionChange: setSelectedRowIds,
    state: {
      sorting,
      pagination,
      rowSelection: selectedRowIds,
    },
  });

  const exportToCSV = () => {
    if (bookings.length === 0) return;
    const headers = ["ID", "Name", "Email", "Total Tickets", "Payment Method", "Amount", "Status", "Date"];
    const csvContent = [
      headers.join(","),
      ...bookings.map((b) => {
        const qty = b.tickets.reduce((sum: number, t: any) => sum + t.quantity, 0);
        const statusLabel = b.bookingStatus === "Cancelled" ? "Canceled" : (b.paymentStatus || "");
        return `"${b._id}","${b.billingInfo?.firstName || ''} ${b.billingInfo?.lastName || ''}","${b.billingInfo?.email || ''}",${qty},"${b.paymentMethod || ''}",${b.totalAmount},"${statusLabel}","${dayjs(b.createdAt).format("YYYY-MM-DD")}"`
      }),
    ].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.setAttribute("href", url);
    link.setAttribute("download", `Bookings_Export_${new Date().getTime()}.csv`);
    link.style.visibility = "hidden";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const totalItems = filteredBookings.length;
  const start = pagination.pageIndex * pagination.pageSize + 1;
  const end = Math.min((pagination.pageIndex + 1) * pagination.pageSize, totalItems);

  return (
    <Card className="shadow-sm border-0">
      <div className="p-3 border-bottom">
        <h5 className="mb-1 fw-bold">Manage Bookings</h5>
      </div>
      <CardHeader className="border-light d-flex justify-content-between align-items-center flex-wrap gap-2 py-3">
          
          <div className="d-flex align-items-center flex-wrap gap-2">
            <div className="d-flex align-items-center">
              <span className="text-muted fs-xs fw-semibold me-2">Show</span>
              <FormSelect
                size="sm"
                value={table.getState().pagination.pageSize}
                onChange={(e) => {
                  table.setPageSize(Number(e.target.value));
                }}
                style={{ width: "70px" }}
              >
                {[10, 20, 30, 40, 50].map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </FormSelect>
            </div>

            <span className="ms-2 me-1 fw-semibold text-muted fs-xs d-flex align-items-center gap-1">
              <Icon icon="filter" className="fs-xs text-primary" /> Filter By:
            </span>

            <Dropdown className="d-inline-block">
              <Dropdown.Toggle
                variant="outline-secondary"
                size="sm"
                className="d-flex align-items-center gap-1 my-1 my-md-0"
              >
                <span className="fw-semibold">
                  {statusFilter === "All" ? "All Statuses" : statusFilter}
                </span>
              </Dropdown.Toggle>
              <Dropdown.Menu>
                <Dropdown.Item active={statusFilter === "All"} onClick={() => setStatusFilter("All")}>
                  All Statuses
                </Dropdown.Item>
                <Dropdown.Item active={statusFilter === "Completed"} onClick={() => setStatusFilter("Completed")}>
                  Completed
                </Dropdown.Item>
                <Dropdown.Item active={statusFilter === "Pending"} onClick={() => setStatusFilter("Pending")}>
                  Pending
                </Dropdown.Item>
                <Dropdown.Item active={statusFilter === "Failed"} onClick={() => setStatusFilter("Failed")}>
                  Failed
                </Dropdown.Item>
                <Dropdown.Item active={statusFilter === "Free"} onClick={() => setStatusFilter("Free")}>
                  Free
                </Dropdown.Item>
                <Dropdown.Item active={statusFilter === "Canceled"} onClick={() => setStatusFilter("Canceled")}>
                  Canceled
                </Dropdown.Item>
              </Dropdown.Menu>
            </Dropdown>
          </div>

          <div className="d-flex align-items-center gap-2 flex-wrap">
            <div className="app-search">
              <input
                type="text"
                className="form-control"
                placeholder="Search..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
              <Icon icon="search" className="app-search-icon text-muted" />
            </div>

            {canDelete && Object.keys(selectedRowIds).length > 0 && (
              <Button variant="danger" size="sm" onClick={handleConfirmBulkDelete}>
                Delete ({Object.keys(selectedRowIds).length})
              </Button>
            )}

            {canExport && (
              <OverlayTrigger placement="top" overlay={<Tooltip id="tooltip-export-csv">Export to CSV</Tooltip>}>
                <Button variant="light" size="sm" onClick={exportToCSV} className="d-flex align-items-center gap-1">
                  <Icon icon="download" className="fs-sm" /> Export
                </Button>
              </OverlayTrigger>
            )}

            <OverlayTrigger
              placement="top"
              overlay={<Tooltip id="tooltip-reset">Reset Filters</Tooltip>}
            >
              <Button
                variant="light"
                size="sm"
                onClick={() => {
                  setSearchTerm("");
                  setStatusFilter("All");
                  table.setPageSize(10);
                }}
                title="Reset"
              >
                <Icon icon="rotate-ccw" className="fs-sm" />
              </Button>
            </OverlayTrigger>

            {canWrite && (
              <Link href="/admin/bookings/edit">
                <Button variant="primary" size="sm" className="d-flex align-items-center gap-1">
                  <Icon icon="plus" className="fs-16" />
                  <span className="d-none d-sm-inline">Add Booking</span>
                </Button>
              </Link>
            )}
          </div>
      </CardHeader>
      <CardBody className="p-0">
        {error && (
          <Alert variant="danger" className="m-3 border-0">
            {error}
          </Alert>
        )}
        <div className="table-responsive">
          <DataTable<Booking> table={table} isLoading={loading} />
        </div>
      </CardBody>
      <CardFooter className="bg-white border-top py-3">
        <TablePagination
          totalItems={totalItems}
          start={start}
          end={end}
          previousPage={() => table.previousPage()}
          canPreviousPage={table.getCanPreviousPage()}
          pageCount={table.getPageCount()}
          pageIndex={table.getState().pagination.pageIndex}
          setPageIndex={(index) => table.setPageIndex(index)}
          nextPage={() => table.nextPage()}
          canNextPage={table.getCanNextPage()}
          showInfo={true}
          itemsName="bookings"
        />
      </CardFooter>
      <BookingDetailsModal
        show={showModal}
        onHide={() => {
          setShowModal(false);
          setSelectedBooking(null);
        }}
        booking={selectedBooking}
      />

      <Modal show={!!cancelTargetBooking} onHide={closeCancelModal} centered>
        <Modal.Header closeButton={!isCancelling}>
          <Modal.Title className="fs-5 fw-semibold">
            Cancel Booking{" "}
            {cancelTargetBooking?._id
              ? `#${cancelTargetBooking._id.substring(cancelTargetBooking._id.length - 4).toUpperCase()}`
              : ""}
          </Modal.Title>
        </Modal.Header>
        <Form onSubmit={handleSubmitCancel}>
          <Modal.Body>
            {cancelTargetBooking && (
              <div className="p-3 mb-3 rounded bg-light border">
                <div className="d-flex justify-content-between align-items-center mb-1">
                  <span className="fw-semibold text-dark">
                    {cancelTargetBooking.billingInfo?.firstName} {cancelTargetBooking.billingInfo?.lastName || ""}
                  </span>
                  <span className="fw-bold text-primary">
                    ₹{Number(cancelTargetBooking.totalAmount || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                  </span>
                </div>
                <div className="text-muted small">
                  {cancelTargetBooking.eventId?.title || "Event Booking"}
                </div>
              </div>
            )}

            {cancelError && (
              <Alert variant="danger" className="py-2 fs-13">
                {cancelError}
              </Alert>
            )}

            {Number(cancelTargetBooking?.totalAmount || 0) > 0 && (
              <Form.Group className="mb-3" controlId="cancelTransactionNumber">
                <Form.Label className="fw-semibold">
                  Transaction Number <span className="text-danger">*</span>
                </Form.Label>
                <Form.Control
                  type="text"
                  required
                  placeholder="Enter transaction number"
                  value={cancelTransactionNumber}
                  onChange={(e) => setCancelTransactionNumber(e.target.value)}
                  disabled={isCancelling}
                />
              </Form.Group>
            )}

            <Form.Group className="mb-1" controlId="cancelReason">
              <Form.Label className="fw-semibold">
                Cancel Reason <span className="text-danger">*</span>
              </Form.Label>
              <Form.Control
                as="textarea"
                rows={3}
                required
                placeholder="Enter cancel reason"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                disabled={isCancelling}
              />
            </Form.Group>
          </Modal.Body>
          <Modal.Footer>
            <Button variant="light" onClick={closeCancelModal} disabled={isCancelling}>
              Close
            </Button>
            <Button variant="danger" type="submit" disabled={isCancelling}>
              {isCancelling ? (
                <>
                  <span className="spinner-border spinner-border-sm me-2" role="status" aria-hidden="true"></span>
                  Canceling...
                </>
              ) : (
                "Submit Cancel"
              )}
            </Button>
          </Modal.Footer>
        </Form>
      </Modal>
      
      {downloadingTxn && (
        <div style={{ position: "absolute", top: "-9999px", left: "-9999px", width: "800px" }}>
          <InvoiceTemplate 
            transaction={downloadingTxn} 
            user={downloadingTxn.user} 
            id={`admin-booking-list-invoice-template-${downloadingTxn.id}`} 
          />
        </div>
      )}
    </Card>
  );
};

export default BookingListContent;
