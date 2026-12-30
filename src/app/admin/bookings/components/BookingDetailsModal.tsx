"use client";
import React, { useState, useEffect } from 'react';
import { Modal, Badge, Table, Button } from 'react-bootstrap';
import { Booking, resendBookingInvoice } from '@/redux/slices/admin/bookingSlice';
import { useAppDispatch, useAppSelector } from '@/redux/hooks';
import { fetchAttendees } from '@/redux/slices/admin/attendeeSlice';
import toast from 'react-hot-toast';
import dayjs from 'dayjs';
import Icon from '@/components/wrappers/Icon';
import html2canvas from "html2canvas";
import jsPDF from "jspdf";
import { InvoiceTemplate } from "@/app/(frontEnd)/profile/components/InvoiceTemplate";
import { TicketTemplate } from "@/app/(frontEnd)/profile/components/TicketTemplate";
import { getAccommodationChargeLabel, resolveAccommodationCharges } from "@/utils/accommodation";

interface BookingDetailsModalProps {
  show: boolean;
  onHide: () => void;
  booking: Booking | null;
}

const BookingDetailsModal: React.FC<BookingDetailsModalProps> = ({ show, onHide, booking }) => {
  const [isDownloading, setIsDownloading] = useState<string | null>(null);
  const [printAttendeeData, setPrintAttendeeData] = useState<any>(null);
  const [isResending, setIsResending] = useState(false);
  const dispatch = useAppDispatch();
  const { attendees } = useAppSelector((state) => state.attendees);

  useEffect(() => {
    if (show && booking) {
      dispatch(fetchAttendees({ limit: 10000 }));
    }
  }, [show, booking, dispatch]);

  const [downloadingTxn, setDownloadingTxn] = useState<any>(null);

  const handleResendInvoice = async () => {
    if (!booking) return;
    if (Number(booking.totalAmount || 0) === 0) {
      toast('Booking is free (₹0.00). Invoices are only generated for paid bookings.', { icon: 'ℹ️' });
      return;
    }
    setIsResending(true);

    try {
      const token = typeof window !== "undefined" ? localStorage.getItem('token') || sessionStorage.getItem('token') : null;
      
      // Fetch fresh full booking details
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
        console.warn("Could not fetch full booking details for resend invoice in modal:", bErr);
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
        console.warn("Could not fetch transactions for resend invoice in modal:", txErr);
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
        const bookingId = booking._id || (booking as any).id;
        let pdfBase64: string | undefined;
        const element = document.getElementById("admin-booking-invoice-template");
        if (element) {
          try {
            const canvas = await html2canvas(element, { scale: 2, useCORS: true, allowTaint: true, windowWidth: 800, logging: false });
            const imgData = canvas.toDataURL("image/jpeg", 0.85);
            const pdf = new jsPDF("p", "mm", "a4");
            const pdfWidth = pdf.internal.pageSize.getWidth();
            const pdfHeight = (canvas.height * pdfWidth) / canvas.width;

            pdf.addImage(imgData, "JPEG", 0, 0, pdfWidth, pdfHeight, undefined, "FAST");
            pdfBase64 = pdf.output("datauristring");
          } catch (captureErr) {
            console.warn("Could not capture modal invoice template, falling back to backend PDF:", captureErr);
          }
        }
        try {
          await dispatch(resendBookingInvoice({ id: bookingId, pdfBase64 })).unwrap();
          toast.success('Invoice resent successfully');
        } catch (error: any) {
          toast.error(error?.message || error || 'Failed to resend invoice');
        } finally {
          setIsResending(false);
          setDownloadingTxn(null);
        }
      }, 2000);

    } catch (error: any) {
      toast.error(error?.message || error || 'Failed to process invoice resend');
      setIsResending(false);
    }
  };

  const handleDownloadTicket = async (bookingId: string, attendeeId: string, attendeeObj: any, eventDetails: any, ticketObj: any) => {
    if (booking?.bookingStatus === 'Cancelled' || attendeeObj?.ticketStatus?.toLowerCase() === 'cancelled') {
      toast.error("This booking/ticket has been cancelled and cannot be downloaded.");
      return;
    }
    if (attendeeObj?.ticketStatus?.toLowerCase() === 'used') {
      toast.error("This ticket has already been used and cannot be downloaded.");
      return;
    }

    setIsDownloading(attendeeId);
    
    let finalEventDetails = eventDetails;
    if (!finalEventDetails?.venueLocation && !finalEventDetails?.venue) {
      try {
        const token = typeof window !== "undefined" ? localStorage.getItem('token') || sessionStorage.getItem('token') : null;
        const eventIdStr = typeof eventDetails === 'string' ? eventDetails : (eventDetails?._id || eventDetails?.id);
        if (eventIdStr) {
          const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api'}/admin/events/${eventIdStr}`, {
            headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) }
          });
          const data = await res.json();
          if (data && data.data) {
            finalEventDetails = data.data;
          }
        }
      } catch (e) {
        console.error("Failed to fetch full event details", e);
      }
    }

    setPrintAttendeeData({
      attendee: { 
        ...attendeeObj, 
        attendeeId,
        ticketName: ticketObj.ticketName,
        ticketPrice: (ticketObj.ticketName && (ticketObj.ticketName.includes('(Under') || ticketObj.ticketName.includes('(Aged'))) ? 0 : (attendeeObj.ticketPrice ?? ticketObj.price ?? ticketObj.ticketPrice ?? 0),
        ticketStatus: attendeeObj.ticketStatus ?? "Unused",
        ticketId: attendeeObj.ticketId || ticketObj.ticketId || ticketObj.id || ticketObj._id,
        paymentStatus: booking?.paymentStatus || "Completed",
        bookingId: booking
      },
      eventDetails: finalEventDetails,
      bookingId,
      attendeeId
    });

    setTimeout(async () => {
      try {
        const ticketEl = 
          document.getElementById(`admin-ticket-template-${attendeeId}`) ||
          document.getElementById(`admin-ticket-template-${attendeeObj?._id}`) ||
          document.getElementById(`admin-ticket-template-${attendeeObj?.name}`) ||
          document.getElementById("admin-ticket-template");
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
    }, 2000);
  };

  if (!booking) return null;

  const isBookingCancelled = booking.bookingStatus === 'Cancelled';
  const bookingStatusLabel = isBookingCancelled ? 'Canceled' : (booking.paymentStatus || booking.bookingStatus);

  const getStatusColor = (status: string) => {
    if (status === 'Completed' || status === 'Free' || status === 'Confirmed') return 'success';
    if (status === 'Pending') return 'warning';
    if (status === 'Failed' || status === 'Canceled' || status === 'Cancelled') return 'danger';
    return 'secondary';
  };

  const bookingIdDisplay = booking._id.substring(booking._id.length - 4).toUpperCase();
  const formattedDate = dayjs(booking.createdAt).format('MMMM DD, YYYY hh:mm A');
  const eventTitle = booking.eventId?.title || 'Unknown Event';

  return (
    <>
    <Modal show={show} onHide={onHide} size="lg" centered>
      <Modal.Header closeButton className="border-bottom-0 pb-0">
        <Modal.Title className="fs-5 fw-semibold">
          Booking ID - {bookingIdDisplay}
        </Modal.Title>
      </Modal.Header>
      <Modal.Body className="pt-2">
        <div className="d-flex justify-content-between mb-4">
          <div className="d-flex align-items-center gap-3">
            <h6 className="mb-0 fw-semibold fs-16">Billing Information</h6>
            <Badge bg={`${getStatusColor(bookingStatusLabel)}-subtle`} text={getStatusColor(bookingStatusLabel)} className="rounded-pill fw-medium px-3 py-1">
              {bookingStatusLabel}
            </Badge>
            {!isBookingCancelled && (
              <Button 
                variant="outline-primary" 
                size="sm" 
                className="ms-2 d-flex align-items-center gap-1"
                onClick={handleResendInvoice}
                disabled={isResending}
              >
                <Icon icon="mail" className="fs-16" />
                {isResending ? 'Sending...' : 'Resend Invoice'}
              </Button>
            )}
          </div>
          <h5 className="mb-0 fw-bold">
            ₹{booking.totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
          </h5>
        </div>

        {isBookingCancelled && (
          <div className="p-3 mb-4 rounded-2 bg-danger-subtle border border-danger border-opacity-25">
            <div className="fw-semibold text-danger mb-1">Booking Canceled</div>
            <div className="text-dark fs-13">
              <strong>Reason:</strong> {booking.cancelReason || '-'}
            </div>
            {booking.cancelTransactionRef && (
              <div className="text-dark fs-13 mt-1">
                <strong>Transaction Number:</strong> {booking.cancelTransactionRef}
              </div>
            )}
            {booking.cancelledAt && (
              <div className="text-muted fs-12 mt-1">
                Canceled On: {dayjs(booking.cancelledAt).format('MMMM DD, YYYY hh:mm A')}
              </div>
            )}
          </div>
        )}

        {/* Cron Details: Email Sent & Email Sent Time (Only show when email is sent) */}
        {Boolean(booking.emailSent) && (
          <div className="p-3 mb-4 rounded-2 bg-light border">
            <div className="row align-items-center">
              <div className="col-md-4 mb-2 mb-md-0">
                <div className="fw-semibold text-dark mb-1 d-flex align-items-center gap-1">
                  <Icon icon="clock" className="fs-16 text-primary" />
                  Cron Details
                </div>
                <span className="text-muted fs-12">Automated invoice & ticket delivery</span>
              </div>
              <div className="col-6 col-md-4">
                <div className="fw-semibold text-dark mb-1">Email Sent</div>
                <Badge bg="success-subtle" text="success" className="px-2 py-1 fs-12 rounded-pill fw-semibold">
                  <Icon icon="check" className="me-1 fs-12" /> Yes
                </Badge>
              </div>
              <div className="col-6 col-md-4">
                <div className="fw-semibold text-dark mb-1">Email Sent Time</div>
                <div className="text-muted fs-13">
                  {booking.emailSentAt 
                    ? dayjs(booking.emailSentAt).format('MMMM DD, YYYY hh:mm A')
                    : 'Sent'}
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="row mb-4">
          <div className="col-md-4 mb-3">
            <div className="fw-semibold text-dark mb-1">Name</div>
            <div className="text-muted">{booking.billingInfo?.firstName} {booking.billingInfo?.lastName || ''}</div>
          </div>
          <div className="col-md-4 mb-3">
            <div className="fw-semibold text-dark mb-1">Email</div>
            <div className="text-muted">{booking.billingInfo?.email || '-'}</div>
          </div>
          <div className="col-md-4 mb-3">
            <div className="fw-semibold text-dark mb-1">Phone</div>
            <div className="text-muted">{booking.billingInfo?.phone || '-'}</div>
          </div>
          <div className="col-md-6 mb-3">
            <div className="fw-semibold text-dark mb-1">Payment Gateway</div>
            <div className="text-muted">{booking.paymentMethod || '-'}</div>
          </div>
          <div className="col-md-6 mb-3">
            <div className="fw-semibold text-dark mb-1">Received On</div>
            <div className="text-muted">{formattedDate}</div>
          </div>
          <div className="col-md-12 mb-3">
            <div className="fw-semibold text-dark mb-1">Event</div>
            <div className="text-muted">{eventTitle}</div>
          </div>
          {(() => {
            const modalAccommodationCharge = resolveAccommodationCharges(
              (booking as any).accommodationCharges,
              booking.totalAmount,
              booking.tickets
            );
            if (modalAccommodationCharge <= 0) return null;
            return (
              <div className="col-md-12 mb-3">
                <div className="p-2 rounded bg-light border d-flex justify-content-between align-items-center">
                  <span className="fw-semibold text-dark" style={{ whiteSpace: 'pre-line' }}>
                    {getAccommodationChargeLabel((booking as any).eventId?.startDate)}
                  </span>
                  <span className="fw-bold text-primary">
                    ₹{modalAccommodationCharge.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                  </span>
                </div>
              </div>
            );
          })()}
        </div>

        <h6 className="fw-semibold mb-3 fs-16">Attendee List</h6>
        <div className="table-responsive">
          <Table className="table-centered table-nowrap mb-0 border-top">
            <thead className="bg-light">
              <tr>
                <th className="fw-semibold py-2">No.</th>
                <th className="fw-semibold py-2">Name</th>
                <th className="fw-semibold py-2">Pass For</th>
                <th className="fw-semibold py-2 text-center">Status</th>
                <th className="fw-semibold py-2 text-end pe-4">Actions</th>
              </tr>
            </thead>
            <tbody>
              {booking.tickets.flatMap((t, tIndex) => 
                t.attendees.map((attendee, aIndex) => {
                  const globalIndex = booking.tickets.slice(0, tIndex).reduce((sum, prevT) => sum + prevT.attendees.length, 0) + aIndex;
                  const attendeeNo = `${bookingIdDisplay}${globalIndex + 1}`;
                  const bId = (booking._id || (booking as any).id)?.toString();
                  const aId = ((attendee as any)._id || (attendee as any).id)?.toString();
                  const aName = attendee.name?.trim().toLowerCase();
                  const tTicketId = ((t.ticketId as any)?._id || (t.ticketId as any)?.id || t.ticketId)?.toString();

                  const matched = (attendees || []).find((att: any) => {
                    const attBookingId = (att.bookingId?._id || att.bookingId?.id || att.bookingId)?.toString();
                    if (attBookingId && bId && attBookingId !== bId) return false;
                    if (aId && (att._id?.toString() === aId || att.id?.toString() === aId)) return true;

                    const attTicketId = (att.ticketId?._id || att.ticketId?.id || att.ticketId)?.toString();
                    const ticketMatches = !tTicketId || !attTicketId || attTicketId === tTicketId;
                    const nameMatches = att.name && aName && att.name.trim().toLowerCase() === aName;

                    if (attBookingId && bId && attBookingId === bId && ticketMatches && nameMatches) {
                      return true;
                    }
                    if (attBookingId && bId && attBookingId === bId && nameMatches) {
                      return true;
                    }
                    return false;
                  });

                  const ticketStatus: string = isBookingCancelled
                    ? 'Cancelled'
                    : (matched?.ticketStatus || (attendee as any).ticketStatus || "Unused");
                  const isUsed = ticketStatus.toLowerCase() === "used";
                  const isCancelled = ticketStatus.toLowerCase() === "cancelled";

                  return (
                    <tr key={attendeeNo}>
                      <td className="py-2 text-muted">{attendeeNo}</td>
                      <td className="py-2 text-muted">{attendee.name || '-'}</td>
                      <td className="py-2 text-muted">{t.ticketName || 'Pass For'}</td>
                      <td className="py-2 text-center">
                        <Badge
                          bg={
                            ticketStatus === 'Used' ? 'primary-subtle' :
                            ticketStatus === 'Cancelled' ? 'danger-subtle' : 'success-subtle'
                          }
                          text={
                            ticketStatus === 'Used' ? 'primary' :
                            ticketStatus === 'Cancelled' ? 'danger' : 'success'
                          }
                          className="px-2 py-1 fs-12 rounded-pill fw-semibold"
                        >
                          {ticketStatus}
                        </Badge>
                      </td>
                      <td className="text-end pe-4 py-2">
                        {!isUsed && !isCancelled ? (
                          <Button 
                            variant="light" 
                            size="sm" 
                            className="btn-icon border bg-transparent text-secondary p-1 rounded-2 shadow-none"
                            onClick={() => handleDownloadTicket(
                              booking._id || (booking as any).id,
                              (attendee as any)._id || attendeeNo,
                              { 
                                ...attendee, 
                                date_of_birth: (attendee as any).date_of_birth || matched?.date_of_birth,
                                age: (attendee as any).age || matched?.age,
                                relation: (attendee as any).relation || matched?.relation,
                                ticketStatus 
                              },
                              booking.eventId,
                              t
                            )}
                            disabled={isDownloading === ((attendee as any)._id || attendeeNo)}
                            title="Download Ticket"
                          >
                            {isDownloading === ((attendee as any)._id || attendeeNo) ? (
                              <span className="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
                            ) : (
                              <Icon icon="eye" className="fs-16" />
                            )}
                          </Button>
                        ) : (
                          <span className="text-muted fs-12">-</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
              {(!booking.tickets || booking.tickets.length === 0 || booking.tickets.every(t => !t.attendees || t.attendees.length === 0)) && (
                <tr>
                  <td colSpan={5} className="text-center text-muted py-3">No attendees found</td>
                </tr>
              )}
            </tbody>
          </Table>
        </div>
      </Modal.Body>
    </Modal>

    {printAttendeeData && (
      <div style={{ position: "absolute", top: "-9999px", left: "-9999px" }}>
        <div id={`admin-ticket-template-${printAttendeeData.attendeeId || printAttendeeData.attendee._id || printAttendeeData.attendee.id || printAttendeeData.attendee.name}`}>
          <TicketTemplate 
            attendee={printAttendeeData.attendee} 
            eventDetails={printAttendeeData.eventDetails} 
            user={{ memberId: booking.userId?.memberId || "", name: `${booking.billingInfo?.firstName || ""} ${booking.billingInfo?.lastName || ""}`.trim() || "Guest" }} 
            bookingId={printAttendeeData.bookingId} 
            pdfMode={true}
          />
        </div>
      </div>
    )}

    {downloadingTxn && (
      <div style={{ position: "absolute", top: "-9999px", left: "-9999px", width: "800px" }}>
        <InvoiceTemplate 
          transaction={downloadingTxn} 
          user={downloadingTxn.user} 
          id="admin-booking-invoice-template" 
        />
      </div>
    )}
    </>
  );
};

export default BookingDetailsModal;
