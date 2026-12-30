"use client";

import React, { useState, useEffect } from "react";
import { Icon as IconifyIcon } from "@iconify/react";
import { useDispatch, useSelector } from "react-redux";
import { OverlayTrigger, Tooltip, Modal } from "react-bootstrap";
import { AppDispatch, RootState } from "@/redux/store";
import { fetchFrontendBookings } from "@/redux/slices/frontEnd/bookingSlice";
import { TicketTemplate } from "./TicketTemplate";
import html2canvas from "html2canvas";
import jsPDF from "jspdf";
import dayjs from "dayjs";
import toast from "react-hot-toast";
import Image from "next/image";

interface OrderItem {
  id: string;
  eventName: string;
  bookingDate: string;
  eventDate: string;
  venue: string;
  attendeesCount: number;
  totalPrice: string;
  status: string;
  category: string;
  rawBooking: any;
}

const Booking = () => {
  const dispatch = useDispatch<AppDispatch>();
  const { user } = useSelector((state: RootState) => state.frontendUser);
  const { bookings, loading: bookingsLoading } = useSelector((state: RootState) => state.frontendBooking);

  const [orderSearch, setOrderSearch] = useState("");
  const [orderStatusFilter, setOrderStatusFilter] = useState("all");
  const [selectedTicket, setSelectedTicket] = useState<OrderItem | null>(null);
  const [isDownloading, setIsDownloading] = useState<string | null>(null);
  const [printAttendeeData, setPrintAttendeeData] = useState<{ attendee: any, eventDetails: any, bookingId: string } | null>(null);
  const [attendeesList, setAttendeesList] = useState<any[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    setIsLoaded(true);
    dispatch(fetchFrontendBookings());

    const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api";
    fetch(`${API_BASE_URL}/events/attendees`)
      .then((res) => res.json())
      .then((data) => {
        if (data && Array.isArray(data.data)) {
          setAttendeesList(data.data);
        }
      })
      .catch((err) => console.error("Error fetching attendees:", err));
  }, [dispatch]);

  if (!isLoaded) return null; // Avoid hydration mismatch


  const handleDownloadTicket = async (bookingId: string, attendeeId: string, attendeeObj: any, eventDetails: any, ticketObj: any) => {
    const parentBooking = bookings.find((b: any) => b._id === bookingId || b.id === bookingId);
    if (parentBooking?.bookingStatus === "Cancelled" || attendeeObj?.ticketStatus === "Cancelled") {
      toast.error("This pass has been cancelled and cannot be downloaded.");
      return;
    }
    setIsDownloading(attendeeId);
    
    // Set the state so the hidden TicketTemplate mounts
    setPrintAttendeeData({
      attendee: { 
        ...attendeeObj, 
        ticketName: ticketObj.ticketName,
        ticketPrice: attendeeObj.ticketPrice ?? ticketObj.price ?? ticketObj.ticketPrice,
        ticketStatus: attendeeObj.ticketStatus ?? "Unused",
        ticketId: attendeeObj.ticketId || ticketObj.ticketId || ticketObj.id || ticketObj._id,
        paymentStatus: attendeeObj.paymentStatus || ticketObj.paymentStatus || bookings.find((b: any) => b._id === bookingId || b.id === bookingId)?.paymentStatus
      },
      eventDetails,
      bookingId
    });

    setTimeout(async () => {
      try {
        const ticketEl = 
          document.getElementById(`profile-ticket-template-${attendeeId}`) ||
          document.getElementById(`profile-ticket-template-${attendeeObj?._id}`) ||
          document.getElementById("profile-ticket-template");

        if (ticketEl) {
          const tCanvas = await html2canvas(ticketEl, { scale: 2, useCORS: true, logging: true });
          const tImgData = tCanvas.toDataURL("image/png");
          const tPdf = new jsPDF("p", "mm", "a4");
          const tPdfWidth = tPdf.internal.pageSize.getWidth();
          const tPdfHeight = (tCanvas.height * tPdfWidth) / tCanvas.width;
          tPdf.addImage(tImgData, "PNG", 0, 0, tPdfWidth, tPdfHeight);
          tPdf.save(`ticket-${attendeeId}.pdf`);
        } else {
          toast.error("Could not generate PDF. Template not found.");
        }
      } catch (error: any) {
        console.error("Ticket PDF generation error", error);
        toast.error("Failed to generate ticket PDF");
      } finally {
        setIsDownloading(null);
        setPrintAttendeeData(null);
      }
    }, 1000);
  };

  // Map Redux Bookings to UI Format
  const orders: OrderItem[] = bookings.map((b: any) => {
    const bId = (b._id || b.id)?.toString();
    const enrichedTickets = (b.tickets || []).map((t: any) => {
      const tTicketId = (t.ticketId?._id || t.ticketId?.id || t.ticketId)?.toString();
      const isAccTicket = Boolean(
        t.ticketName?.toLowerCase().includes('accompany') ||
        t.ticketId?.ticketName?.toLowerCase().includes('accompany')
      );
      const enrichedAttendees = (t.attendees || []).map((a: any) => {
        const aId = (a._id || a.id)?.toString();
        const aName = a.name?.trim().toLowerCase();

        // Match with attendee record from database
        const matched = attendeesList.find((att: any) => {
          const attBookingId = (att.bookingId?._id || att.bookingId?.id || att.bookingId)?.toString();
          if (attBookingId && bId && attBookingId !== bId) return false;
          if (aId && (att._id === aId || att.id === aId)) return true;

          const attTicketId = (att.ticketId?._id || att.ticketId?.id || att.ticketId)?.toString();
          const sameTicket = !attTicketId || !tTicketId || attTicketId === tTicketId;
          const sameName = att.name && aName && att.name.trim().toLowerCase() === aName;
          return sameTicket && sameName;
        });

        const ticketStatus = b.bookingStatus === "Cancelled"
          ? "Cancelled"
          : (a.ticketStatus || matched?.ticketStatus || "Unused");
        const isPrimaryAttendee = a.isPrimary !== undefined 
          ? Boolean(a.isPrimary) 
          : (matched?.isPrimary !== undefined ? Boolean(matched.isPrimary) : (!isAccTicket && (!a.relation || a.relation.toLowerCase() === 'self')));

        return {
          ...a,
          date_of_birth: a.date_of_birth || matched?.date_of_birth,
          age: a.age || matched?.age,
          relation: a.relation || matched?.relation,
          ticketStatus,
          status: ticketStatus,
          attendeeRecordId: matched?._id || a._id,
          isPrimary: isPrimaryAttendee,
        };
      });

      return {
        ...t,
        attendees: enrichedAttendees,
      };
    });

    return {
      id: b._id,
      eventName: b.eventId?.title || "Unknown Event",
      bookingDate: dayjs(b.createdAt).format('DD MMMM YYYY, hh:mm A'),
      eventDate: b.eventId?.startDate ? dayjs(b.eventId.startDate).format('DD MMM YYYY, hh:mm A') : "",
      venue: b.eventId?.venueLocation || "TBD",
      attendeesCount: Array.isArray(b.tickets) ? b.tickets.reduce((acc: number, t: any) => acc + (t.quantity || 1), 0) : 1,
      totalPrice: `₹ ${b.totalAmount || 0}`,
      status: b.bookingStatus === 'Cancelled'
        ? 'Canceled'
        : ((b.paymentStatus === 'Completed' || b.paymentStatus === 'Failed' || b.paymentStatus === 'Free') ? b.paymentStatus : 'Pending'),
      category: b.eventId?.category || "Event",
      rawBooking: {
        ...b,
        tickets: enrichedTickets,
      },
    };
  });

  const filteredOrders = orders.filter((ord) => {
    const matchesSearch =
      ord.eventName.toLowerCase().includes(orderSearch.toLowerCase()) ||
      ord.id.toLowerCase().includes(orderSearch.toLowerCase());
    const matchesStatus = orderStatusFilter === "all" || ord.status.toLowerCase() === orderStatusFilter;
    return matchesSearch && matchesStatus;
  });

  return (
    <div className="tab-pane fade show active">
      <div className="account-content-card p-3 p-md-3">
        <div className="d-flex flex-wrap align-items-center justify-content-between pb-3 mb-4 border-bottom gap-3">
          <div>
            <h4 className="card-header-title mb-1">
              <IconifyIcon icon="lucide:ticket" className="text-primary" />
              Event & Conference Registrations
            </h4>
            <p className="text-muted small mb-0">View tickets, registration details, and download receipts for your bookings.</p>
          </div>

          {/* Filter and Search Bar */}
          <div className="d-flex flex-wrap align-items-center gap-2">
            <div className="input-group input-group-sm" style={{ width: "240px" }}>
              <span className="input-group-text bg-white">
                <IconifyIcon icon="lucide:search" />
              </span>
              <input
                type="text"
                className="form-control"
                placeholder="Search event or booking ID..."
                value={orderSearch}
                onChange={(e) => setOrderSearch(e.target.value)}
              />
            </div>

            <select
              className="form-select form-select-sm"
              style={{ width: "140px" }}
              value={orderStatusFilter}
              onChange={(e) => setOrderStatusFilter(e.target.value)}
            >
              <option value="all">All Status</option>
              <option value="completed">Completed</option>
              <option value="pending">Pending</option>
              <option value="failed">Failed</option>
              <option value="free">Free</option>
              <option value="canceled">Canceled</option>
            </select>
          </div>
        </div>

        {bookingsLoading ? (
          <div className="text-center py-5">
            <div className="spinner-border text-primary" role="status">
              <span className="visually-hidden">Loading...</span>
            </div>
            <p className="text-muted mt-3">Fetching your bookings...</p>
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="text-center py-5">
            <IconifyIcon icon="lucide:calendar-x" width="48" className="text-muted mb-3" />
            <h5 className="fw-semibold text-muted">No booking found</h5>
            <p className="text-muted small">Try adjusting your search criteria or register for upcoming events.</p>
          </div>
        ) : (
          <div className="table-responsive">
            <table className="table account-table align-middle">
              <thead>
                <tr>
                  <th>Booking ID</th>
                  <th>Date</th>
                  <th>Event & Details</th>
                  <th>Attendees</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th className="text-end">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredOrders.map((ord) => (
                  <tr key={ord.id}>
                    <td className="fw-bold text-primary">#{ord.id.substring(ord.id.length - 4).toUpperCase()}</td>
                    <td>
                      <div className="fw-semibold text-dark mb-1">{ord.bookingDate}</div>
                    </td>
                    <td>
                      <div className="fw-semibold text-dark mb-1">{ord.eventName}</div>
                      <div className="small text-muted d-flex align-items-center gap-1">
                        <IconifyIcon icon="lucide:map-pin" width="14" /> {ord.venue}
                      </div>
                    </td>
                    <td>{ord.attendeesCount} Person(s)</td>
                    <td className="fw-bold text-dark">{ord.totalPrice}</td>
                    <td>
                      <span className={`badge ${
                        ord.status === 'Completed' || ord.status === 'Free'
                          ? 'bg-success text-success border-success'
                          : ord.status === 'Canceled' || ord.status === 'Failed'
                            ? 'bg-danger text-danger border-danger'
                            : 'bg-warning text-warning border-warning'
                      } bg-opacity-10 border border-opacity-25 px-2.5 py-1.5 rounded-pill`}>
                        {ord.status}
                      </span>
                    </td>
                    <td className="text-end">
                      <div className="d-flex align-items-center justify-content-end gap-2">
                        <button
                          className="btn btn-sm btn-primary d-inline-flex align-items-center gap-1 text-nowrap"
                          onClick={() => setSelectedTicket(ord)}
                        >
                          <IconifyIcon icon="lucide:qr-code" width="14" /> View Details
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* DETAILED BOOKING MODAL */}
      <Modal show={!!selectedTicket} onHide={() => setSelectedTicket(null)} size="lg" centered>
        <Modal.Header closeButton className="border-bottom-0 pb-0">
          <Modal.Title className="fw-bold text-dark fs-5">
            Booking ID - {selectedTicket?.id.substring(selectedTicket?.id.length - 4).toUpperCase()}
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="pt-2">
          {/* Billing Info Header */}
          <div className="d-flex align-items-center justify-content-between mb-4 pb-3 border-bottom">
            <div className="d-flex align-items-center gap-3">
              <h6 className="mb-0 fw-bold text-secondary">Billing Information</h6>
              <span className={`badge ${
                selectedTicket?.status === 'Completed' || selectedTicket?.status === 'Free'
                  ? 'bg-primary text-primary'
                  : selectedTicket?.status === 'Canceled' || selectedTicket?.status === 'Failed'
                    ? 'bg-danger text-danger'
                    : 'bg-warning text-warning'
              } bg-opacity-10 px-3 py-1 rounded-pill`}>
                {selectedTicket?.status === 'Completed' ? 'Confirmed' : selectedTicket?.status || 'Pending'}
              </span>
              {/* <button className="btn btn-sm btn-outline-danger d-inline-flex align-items-center gap-1 border-danger text-danger bg-white">
                <IconifyIcon icon="lucide:mail" width="14" /> Resend Invoice
              </button> */}
            </div>
            <div className="fw-bold fs-5 text-dark">
              {selectedTicket?.totalPrice}
            </div>
          </div>

          {/* User & Payment Details Grid */}
          <div className="row g-4 mb-4 pb-4 border-bottom">
            <div className="col-md-4">
              <div className="text-dark fw-bold mb-1">Name</div>
              <div className="text-muted small">
                {selectedTicket?.rawBooking?.billingInfo?.firstName} {selectedTicket?.rawBooking?.billingInfo?.lastName || ""}
              </div>
            </div>
            <div className="col-md-4">
              <div className="text-dark fw-bold mb-1">Email</div>
              <div className="text-muted small">{selectedTicket?.rawBooking?.billingInfo?.email || "-"}</div>
            </div>
            <div className="col-md-4">
              <div className="text-dark fw-bold mb-1">Phone</div>
              <div className="text-muted small">{selectedTicket?.rawBooking?.billingInfo?.phone || "-"}</div>
            </div>
            <div className="col-md-4 mt-4">
              <div className="text-dark fw-bold mb-1">Payment Gateway</div>
              <div className="text-muted small">{selectedTicket?.rawBooking?.paymentMethod || "Manual"}</div>
            </div>
            <div className="col-md-4 mt-4">
              <div className="text-dark fw-bold mb-1">Received On</div>
              <div className="text-muted small">
                {selectedTicket?.rawBooking?.createdAt ? dayjs(selectedTicket.rawBooking.createdAt).format('MMMM DD, YYYY hh:mm A') : "-"}
              </div>
            </div>
          </div>

          {/* Event Section */}
          <div className="mb-4">
            <div className="text-dark fw-bold mb-1">Event</div>
            <div className="text-muted small">{selectedTicket?.eventName}</div>
          </div>

          {selectedTicket?.rawBooking?.bookingStatus === 'Cancelled' && (
            <div className="alert alert-danger py-2 px-3 mb-4 small">
              <div className="fw-bold mb-1">This booking has been canceled.</div>
              {selectedTicket?.rawBooking?.cancelReason && (
                <div><strong>Reason:</strong> {selectedTicket.rawBooking.cancelReason}</div>
              )}
              {selectedTicket?.rawBooking?.cancelTransactionRef && (
                <div><strong>Transaction Number:</strong> {selectedTicket.rawBooking.cancelTransactionRef}</div>
              )}
            </div>
          )}

          {/* Attendee List */}
          <div className="mb-2">
            <h6 className="fw-bold text-secondary mb-3">Attendee List</h6>
            <div className="table-responsive">
              <table className="table align-middle table-hover">
                <thead className="bg-light text-muted small">
                  <tr>
                    <th className="fw-semibold border-0 rounded-start">No.</th>
                    <th className="fw-semibold border-0">Name</th>
                    <th className="fw-semibold border-0">Pass For</th>
                    <th className="fw-semibold border-0 text-center">Pass Status</th>
                    <th className="fw-semibold border-0 text-center rounded-end">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {(orders.find((ord) => ord.id === selectedTicket?.id)?.rawBooking || selectedTicket?.rawBooking)?.tickets?.flatMap((t: any, tIndex: number) => 
                    (t.attendees || [{ _id: 'dummy', name: 'Attendee' }]).map((a: any, aIndex: number) => {
                      const rowNo = `${selectedTicket!.id.substring(selectedTicket!.id.length - 4).toUpperCase()}${tIndex + 1}${aIndex + 1}`;
                      const isUsed = a.ticketStatus === "Used";
                      return (
                        <tr key={a._id || rowNo}>
                          <td className="text-muted small">{rowNo}</td>
                          <td className="text-muted small">{a.name}</td>
                          <td className="text-muted small">{t.ticketName}</td>
                          <td className="text-center">
                            <span className={`badge ${
                              isUsed ? 'bg-primary text-primary border-primary' : 
                              a.ticketStatus === 'Cancelled' ? 'bg-danger text-danger border-danger' : 
                              'bg-success text-success border-success'
                            } bg-opacity-10 border border-opacity-25 px-2.5 py-1.5 rounded-pill`}>
                              {a.ticketStatus || "Unused"}
                            </span>
                          </td>
                          <td className="text-center">
                            {!isUsed && a.ticketStatus !== 'Cancelled' && selectedTicket?.rawBooking?.bookingStatus !== 'Cancelled' && (
                              <OverlayTrigger
                                placement="top"
                                overlay={<Tooltip id={`tooltip-ticket-${a._id || a.id}`}>Download Pass</Tooltip>}
                              >
                                <button
                                  className="btn btn-sm btn-light text-primary border rounded"
                                  onClick={() => handleDownloadTicket(selectedTicket!.id, a.attendeeRecordId || a._id, a, selectedTicket!.rawBooking.eventId, t)}
                                  disabled={isDownloading === (a.attendeeRecordId || a._id)}
                                >
                                  {isDownloading === (a.attendeeRecordId || a._id) ? (
                                    <span className="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
                                  ) : (
                                    <IconifyIcon icon="lucide:download" width="16" />
                                  )}
                                </button>
                              </OverlayTrigger>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </Modal.Body>
      </Modal>

      {/* Hidden Ticket Template for PDF Generation */}
      {printAttendeeData && (
        <div style={{ position: "absolute", left: "-9999px", top: "-9999px" }}>
          <div 
            id={`profile-ticket-template-${printAttendeeData.attendee._id || printAttendeeData.attendee.id || ""}`}
          >
            <div id="profile-ticket-template">
              <TicketTemplate 
                attendee={printAttendeeData.attendee} 
                eventDetails={printAttendeeData.eventDetails} 
                user={user} 
                bookingId={printAttendeeData.bookingId} 
                pdfMode={true}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Booking;
