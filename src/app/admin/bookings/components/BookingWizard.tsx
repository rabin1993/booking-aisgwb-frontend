"use client";
import React, { useState, useEffect, useMemo } from "react";
import {
  Card,
  CardBody,
  CardHeader,
  Form,
  Button,
  Row,
  Col,
  InputGroup,
  Alert,
  Modal
} from "react-bootstrap";
import { useAppDispatch, useAppSelector } from "@/redux/hooks";
import { fetchEvents } from "@/redux/slices/admin/eventSlice";
import { fetchUsers } from "@/redux/slices/admin/userSlice";
import { fetchGroups } from "@/redux/slices/admin/groupSlice";
import { fetchTickets } from "@/redux/slices/admin/ticketSlice";
import { createBooking, fetchBookingById, updateBooking, fetchEventAttendees, fetchUserMembership } from "@/redux/slices/admin/bookingSlice";
import { getAccommodationChargeLabel, resolveAccommodationCharges } from "@/utils/accommodation";
import { useRouter, useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
const Select = dynamic(() => import("react-select"), { ssr: false });
import Swal from "sweetalert2";
import Icon from "@/components/wrappers/Icon";
import dayjs from "dayjs";
import customParseFormat from "dayjs/plugin/customParseFormat";
dayjs.extend(customParseFormat);
import html2canvas from "html2canvas";
import jsPDF from "jspdf";
import { InvoiceTemplate } from "@/app/(frontEnd)/profile/components/InvoiceTemplate";
import { TicketTemplate } from "@/app/(frontEnd)/profile/components/TicketTemplate";
import { useSettingsContext } from "@/context/useSettingsContext";

const BookingWizard = () => {
  const router = useRouter();
  const dispatch = useAppDispatch();
  const { events } = useAppSelector((state) => state.events);
  const { tickets } = useAppSelector((state) => state.tickets);
  const { users } = useAppSelector((state) => state.users);
  const { groups } = useAppSelector((state) => state.groups);
  
  const { setting } = useSettingsContext();
  const underAgeLimit = parseInt(setting('general.under_age', '10')) || 10;
  const underAgeNote = setting('general.under_age_note') || setting('under_age_note') || '';
  const agedAboveLimit = parseInt(setting('general.aged_above', '70')) || 70;
  const aboveAgeNote = setting('general.aged_above_note') || setting('aged_above_note') || '';
  const rawAccommodationCharge = setting('general.accommodation_charges', '0');
  const accommodationCharges = Math.max(
    0,
    Number(String(rawAccommodationCharge ?? '0').replace(/[^\d.]/g, '')) || 0
  );
  const todayStr = dayjs().format("YYYY-MM-DD");

  const calculateAgeFromDob = (dobString: string): string => {
    if (!dobString) return "";
    const parts = dobString.split("-");
    let birthYear = NaN, birthMonth = NaN, birthDay = NaN;
    if (parts.length >= 3) {
      birthYear = parseInt(parts[0], 10);
      birthMonth = parseInt(parts[1], 10);
      birthDay = parseInt(parts[2], 10);
    }
    if (isNaN(birthYear) || isNaN(birthMonth) || isNaN(birthDay)) {
      const dob = new Date(dobString);
      if (isNaN(dob.getTime())) return "";
      birthYear = dob.getFullYear();
      birthMonth = dob.getMonth() + 1;
      birthDay = dob.getDate();
    }
    const today = new Date();
    const currentYear = today.getFullYear();
    const currentMonth = today.getMonth() + 1;
    const currentDay = today.getDate();

    let age = currentYear - birthYear;
    if (currentMonth < birthMonth || (currentMonth === birthMonth && currentDay < birthDay)) {
      age--;
    }
    return age >= 0 ? String(age) : "0";
  };

  const isAccompanyingTicket = (ticket: any) => {
    if (!ticket) return false;
    const ticketGroupId = typeof ticket.groupId === 'object' && ticket.groupId !== null
      ? (ticket.groupId as any)._id
      : ticket.groupId;
    const accPersonGroupId = process.env.NEXT_PUBLIC_ACCOMPANYING_PERSON_GROUP_ID;
    const isAccName = (ticket.ticketName || ticket.name || '').toLowerCase().includes('accompany');
    return Boolean(
      (accPersonGroupId && ticketGroupId && ticketGroupId === accPersonGroupId) ||
      isAccName ||
      ticket.isAccompanying
    );
  };

  const getTicketInfoForAttendeeItem = (ticket: any, att: any) => {
    const rawName = ticket?.ticketName || ticket?.name || 'Event Ticket';
    const cleanBase = rawName.replace(/\s*\((Under|Aged)[^)]*\)/gi, '').trim();
    const isAcc = isAccompanyingTicket(ticket);
    const ageNum = parseInt(att?.age);

    const isWaiver = att?.is_waiver === 'yes';
    const isUnderAge = isAcc && isWaiver;
    const isAboveAge = !isAcc && isWaiver;
    const shouldShowAge = isWaiver;

    const finalPrice = isWaiver ? 0 : (ticket?.ticketPrice || 0);
    const finalName = shouldShowAge && att?.age 
      ? `${cleanBase} (Aged ${att.age})` 
      : shouldShowAge 
        ? `${cleanBase} (${isAcc ? `${underAgeLimit} OR Below` : `${agedAboveLimit} & Above`})`
        : cleanBase;

    return {
      ticket,
      cleanBase,
      isAcc,
      ageNum,
      isUnderAge,
      isAboveAge,
      shouldShowAge,
      isWaiver,
      finalPrice,
      finalName
    };
  };
  

  const [step, setStep] = useState(1);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paymentMode, setPaymentMode] = useState("Online");
  const [transactionNumber, setTransactionNumber] = useState("");
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [ticketSelections, setTicketSelections] = useState<{ [key: string]: number }>({});
  const [includeAccommodation, setIncludeAccommodation] = useState(false);
  const [userMembership, setUserMembership] = useState<any>(null);
  
  const [billingInfo, setBillingInfo] = useState({ firstName: "", lastName: "", email: "", phone: "" });

  // attendees structure: { [ticketId]: [ { name: "" }, { name: "" } ] }
  const [attendees, setAttendees] = useState<{ [key: string]: {
    [x: string]: any; name: string 
}[] }>({});
  const [attendeeErrors, setAttendeeErrors] = useState<any>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isFetching, setIsFetching] = useState(false);
  const [downloadingTxn, setDownloadingTxn] = useState<any>(null);
  const [downloadingTickets, setDownloadingTickets] = useState<any[]>([]);

  const [eventAttendees, setEventAttendees] = useState<any[]>([]);
  const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api";

  const selectedUser = useMemo(() => users.find(u => u.id === selectedUserId || (u as any)._id === selectedUserId), [users, selectedUserId]);

  const searchParams = useSearchParams();
  const id = searchParams.get("id");
  const isEdit = !!id;
  const [mounted, setMounted] = useState(false);

  const filteredUsers = useMemo(() => {
    const userGroup = groups.find(g => g.name.toLowerCase() === 'user');
    return userGroup ? users.filter(u => u.groupId === userGroup.id) : users;
  }, [groups, users]);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    dispatch(fetchEvents({ limit: 1000 }));
    dispatch(fetchUsers());
    dispatch(fetchGroups());
    if (id) {
      setIsFetching(true);
      dispatch(fetchBookingById(id))
        .unwrap()
        .then((booking) => {
          setSelectedEventId(booking.eventId?._id || booking.eventId);
          setSelectedUserId(booking.userId?._id || booking.userId || null);
          
          setBillingInfo({
            firstName: booking.billingInfo?.firstName || "",
            lastName: booking.billingInfo?.lastName || "",
            email: booking.billingInfo?.email || "",
            phone: booking.billingInfo?.phone || ""
          });

          const initSelections: { [key: string]: number } = {};
          const initAttendees: { [key: string]: { name: string; age?: string; date_of_birth?: string; relation?: string }[] } = {};
          
          booking.tickets?.forEach((t: any) => {
            const tId = t.ticketId?._id || t.ticketId;
            initSelections[tId] = (initSelections[tId] || 0) + (t.quantity || 1);
            const mappedAtts = (t.attendees && t.attendees.length > 0)
              ? t.attendees.map((att: any) => ({
                  name: att.name || "",
                  age: att.age || "",
                  date_of_birth: att.date_of_birth || "",
                  relation: att.relation || ""
                }))
              : Array.from({ length: t.quantity || 1 }).map(() => ({ name: "", age: "", date_of_birth: "", relation: "" }));
            initAttendees[tId] = [...(initAttendees[tId] || []), ...mappedAtts];
          });
          
          setTicketSelections(initSelections);
          setAttendees(initAttendees);
          setIncludeAccommodation(
            Boolean(
              booking.includeAccommodation ||
                resolveAccommodationCharges(booking.accommodationCharges, booking.totalAmount, booking.tickets) > 0
            )
          );
          
          // Pre-fetch tickets for the event
          dispatch(fetchTickets(booking.eventId?._id || booking.eventId));
          setIsFetching(false);
        })
        .catch((err) => {
          Swal.fire("Error", err || "Failed to load booking", "error");
          setIsFetching(false);
        });
    }
  }, [dispatch, id]);

  useEffect(() => {
    if (selectedEventId && !isEdit) {
      dispatch(fetchTickets(selectedEventId));
      setTicketSelections({});
      setAttendees({});
    }
  }, [selectedEventId, dispatch, isEdit]);

  useEffect(() => {
    if (selectedEventId) {
      dispatch(fetchEventAttendees(selectedEventId))
        .unwrap()
        .then((data: any) => {
          if (data) {
            const valid = data.filter((a: any) => {
              const aEventId = a.eventId?._id || a.eventId?.id || a.eventId;
              return aEventId === selectedEventId && a.ticketStatus !== 'Cancelled' && a.bookingId?.bookingStatus !== 'Cancelled';
            });
            setEventAttendees(valid);
          }
        })
        .catch((err: any) => console.error("Failed to fetch attendees for seat calc", err));
    }
  }, [selectedEventId, dispatch]);

  const selectedEvent = useMemo(() => events.find(e => e._id === selectedEventId || e.id === selectedEventId), [events, selectedEventId]);

  const parseDate = (d: string | null | undefined) => {
    if (!d) return null;
    let obj = dayjs(d, ["YYYY-MM-DD", "DD-MM-YYYY", "MM/DD/YYYY", "DD/MM/YYYY", "DD MMM YYYY"], true);
    if (!obj.isValid()) obj = dayjs(d);
    return obj.isValid() ? obj : null;
  };

  const isEventRegistrationOver = (ev: any) => {
    if (!ev) return false;
    const now = dayjs();
    const activeRegClose = ev.registrationClose || ev.endDate;
    const endObj = parseDate(activeRegClose);
    if (!endObj) return false;

    const activeRegOpen = ev.registrationOpen || ev.startDate;
    const startObj = parseDate(activeRegOpen);

    // If registration open / start date and current date are the same, registration is active today
    if (startObj && startObj.isSame(now, 'day')) {
      return false;
    }

    // If registration close is today and no end time specified, open through end of day
    if (endObj.isSame(now, 'day') && !ev.endTime) {
      return false;
    }

    let finalEnd = endObj.endOf('day');
    if (ev.endTime) {
      let timeObj = dayjs(ev.endTime, ["HH:mm", "HH:mm:ss", "hh:mm A", "h:mm A", "h:mmA", "hh:mmA"], true);
      if (!timeObj.isValid()) timeObj = dayjs(`1970-01-01T${ev.endTime}`);
      if (timeObj.isValid()) {
        finalEnd = endObj.hour(timeObj.hour()).minute(timeObj.minute()).second(timeObj.second());
      }
    }

    return finalEnd.isBefore(now);
  };

  const getTicketDateStatus = (ticket: any, ev: any) => {
    const now = dayjs();

    // 1. If event-level registration date is over, every ticket is date over
    if (isEventRegistrationOver(ev)) {
      const endObj = parseDate(ev?.registrationClose || ev?.endDate);
      const formatted = endObj ? endObj.format('MMM DD, YYYY') : null;
      return {
        isDateOver: true,
        isUpcoming: false,
        isSoldOut: false,
        isCartAvailable: false,
        remaining: 0,
        startFormatted: null,
        endFormatted: formatted,
        ticketCloseFormatted: formatted,
        bookingCloseFormatted: formatted || "",
      };
    }

    const activeStartDate = ticket.startDate || ev?.registrationOpen || ev?.startDate;
    const startObj = parseDate(activeStartDate);

    const activeEndDate = ticket.endDate || ev?.registrationClose || ev?.endDate || ev?.startDate;
    const endObj = parseDate(activeEndDate);
    const activeEndTime = ticket.endTime || ev?.endTime;

    let isDateOver = false;
    if (endObj) {
      const isStartSameAsToday = startObj ? startObj.isSame(now, 'day') : false;
      const isEndSameAsToday = endObj.isSame(now, 'day');

      // If start date and current date are the same, it is NOT date over (ticket cart available)
      if (isStartSameAsToday) {
        isDateOver = false;
      } else {
        let finalEnd = endObj.endOf('day');
        if (activeEndTime) {
          let timeObj = dayjs(activeEndTime, ["HH:mm", "HH:mm:ss", "hh:mm A", "h:mm A", "h:mmA", "hh:mmA"], true);
          if (!timeObj.isValid()) timeObj = dayjs(`1970-01-01T${activeEndTime}`);
          if (timeObj.isValid()) {
            finalEnd = endObj.hour(timeObj.hour()).minute(timeObj.minute()).second(timeObj.second());
          }
        }

        if (isEndSameAsToday && !activeEndTime) {
          isDateOver = false;
        } else {
          isDateOver = finalEnd.isBefore(now);
        }
      }
    }

    let isUpcoming = false;
    if (startObj) {
      // If start date and current date are the same, it is AVAILABLE (not upcoming)
      if (startObj.isSame(now, 'day')) {
        isUpcoming = false;
      } else if (startObj.startOf('day').isAfter(now)) {
        isUpcoming = true;
      }
    }

    const bookedCount = eventAttendees.filter(a => {
      const aTicketId = a.ticketId?._id || a.ticketId?.id || a.ticketId;
      const isUnderAge = a.ticketName && typeof a.ticketName === 'string' && (a.ticketName.includes('(Under') || (a.ticketName.includes('(Aged') && a.ticketName.toLowerCase().includes('accompany')));
      return (aTicketId === ticket._id || aTicketId === ticket.id) && a.ticketStatus !== 'Cancelled' && !isUnderAge;
    }).length;
    const remaining = Math.max(0, (ticket.numberOfTickets || 0) - bookedCount);
    const isSoldOut = remaining <= 0;

    const isCartAvailable = !isDateOver && !isUpcoming && !isSoldOut;

    let endFormatted: string | null = null;
    if (endObj) {
      endFormatted = endObj.format('MMM DD, YYYY');
    }

    let startFormatted: string | null = null;
    if (startObj) {
      startFormatted = startObj.format('MMM DD, YYYY');
    }

    // Ticket-specific close date
    const ticketEndObj = parseDate(ticket.endDate) || endObj;
    const ticketCloseFormatted = ticketEndObj ? ticketEndObj.format('MMM DD, YYYY') : endFormatted;

    // Event-wide booking registration close date
    const eventRegCloseObj = parseDate(ev?.registrationClose || ev?.endDate);
    const bookingCloseFormatted = eventRegCloseObj ? eventRegCloseObj.format('MMM DD, YYYY') : (endFormatted || "");

    return {
      isDateOver,
      isUpcoming,
      isSoldOut,
      isCartAvailable,
      remaining,
      startFormatted,
      endFormatted,
      ticketCloseFormatted,
      bookingCloseFormatted,
    };
  };

  const eventRegClosed = isEventRegistrationOver(selectedEvent);
  const regCloseFormatted = parseDate(selectedEvent?.registrationClose || selectedEvent?.endDate)?.format('MMM DD, YYYY') || "";

  const activeTickets = useMemo(() => {
    if (eventRegClosed && !isEdit) return [];
    return tickets
      .filter((t: any) => {
        if (t.isActive === false) return false;
        const tId = t._id || t.id;
        // In edit mode, retain tickets that are already part of this booking
        if (isEdit && tId && (ticketSelections[tId] || 0) > 0) return true;
        if (eventRegClosed) return false;
        const status = getTicketDateStatus(t, selectedEvent);
        return !status.isDateOver && !status.isUpcoming;
      })
      .sort((a: any, b: any) => {
        const isAccA = isAccompanyingTicket(a);
        const isAccB = isAccompanyingTicket(b);
        if (!isAccA && isAccB) return -1;
        if (isAccA && !isAccB) return 1;
        return 0;
      });
  }, [tickets, selectedEvent, eventRegClosed, eventAttendees, isEdit, ticketSelections]);

  const sortedSelectedTicketIds = useMemo(() => {
    return Object.keys(ticketSelections)
      .filter(id => ticketSelections[id] > 0)
      .sort((a, b) => {
        const ticketA = tickets.find(t => t._id === a || t.id === a);
        const ticketB = tickets.find(t => t._id === b || t.id === b);
        const isAccA = isAccompanyingTicket(ticketA);
        const isAccB = isAccompanyingTicket(ticketB);
        if (!isAccA && isAccB) return -1;
        if (isAccA && !isAccB) return 1;
        return 0;
      });
  }, [ticketSelections, tickets]);

  const isTicketDisabled = (ticket: any) => {
    const status = getTicketDateStatus(ticket, selectedEvent);
    return !status.isCartAvailable;
  };

  useEffect(() => {
    if (selectedUser && !isFetching) {
      const uName = selectedUser.name || ((selectedUser as any)?.firstName ? `${(selectedUser as any).firstName} ${(selectedUser as any).lastName || ''}`.trim() : '');
      const nameParts = uName.split(" ") || [];
      setBillingInfo({
        firstName: nameParts[0] || (selectedUser as any)?.firstName || "",
        lastName: nameParts.slice(1).join(" ") || (selectedUser as any)?.lastName || "",
        email: selectedUser.email || "",
        phone: selectedUser.mobile || (selectedUser as any)?.phone || ""
      });
    }
  }, [selectedUser, isFetching]);

  // Fetch live membership status when user is selected
  useEffect(() => {
    if (selectedUserId) {
      dispatch(fetchUserMembership(selectedUserId))
        .unwrap()
        .then((json: any) => {
          if (json.success && json.data) {
            if (Array.isArray(json.data)) {
              setUserMembership(json.data[0]);
            } else {
              setUserMembership(json.data);
            }
          } else {
            setUserMembership(null);
          }
        })
        .catch(() => setUserMembership(null));
    } else {
      setUserMembership(null);
    }
  }, [selectedUserId, dispatch]);

  const handleTicketQuantityChange = (ticketId: string, delta: number, maxQty: number) => {
    if (delta > 0) {
      const ticketToAdd = activeTickets.find(t => t.id === ticketId || t._id === ticketId);
      if (ticketToAdd) {
        const dateStatus = getTicketDateStatus(ticketToAdd, selectedEvent);
        if (!dateStatus.isCartAvailable) {
          if (dateStatus.isUpcoming) {
            Swal.fire({
              icon: 'info',
              title: 'Upcoming Ticket',
              text: `Sale for this ticket starts on ${dateStatus.startFormatted}.`,
            });
            return;
          }
          if (dateStatus.isDateOver) {
            Swal.fire({
              icon: 'warning',
              title: 'Attention!',
              text: 'The booking period for this ticket has ended.',
            });
            return;
          }
          if (dateStatus.isSoldOut) {
            Swal.fire({
              icon: 'error',
              title: 'Sold Out',
              text: 'This ticket is sold out.',
            });
            return;
          }
        }
        const ticketGroupId = typeof ticketToAdd.groupId === 'object' && ticketToAdd.groupId !== null
            ? (ticketToAdd.groupId as any)._id
            : ticketToAdd.groupId;
        const accPersonGroupId = process.env.NEXT_PUBLIC_ACCOMPANYING_PERSON_GROUP_ID;
        
        const isAccPersonByName = (ticketToAdd as any).ticketName?.toLowerCase().includes('accompany') || (ticketToAdd as any).name?.toLowerCase().includes('accompany');
        const isPrimaryPass = (ticketGroupId && ticketGroupId !== accPersonGroupId) && !isAccPersonByName;

        if (isPrimaryPass) {
            const otherPrimarySelected = activeTickets.find(t => {
                const gId = typeof t.groupId === 'object' && t.groupId !== null
                    ? (t.groupId as any)._id
                    : t.groupId;
                const isOtherAccPersonByName = (t as any).ticketName?.toLowerCase().includes('accompany') || (t as any).name?.toLowerCase().includes('accompany');
                const isOtherPrimary = (gId && gId !== accPersonGroupId) && !isOtherAccPersonByName;
                return isOtherPrimary && (t.id !== ticketId && t._id !== ticketId) && (ticketSelections[t.id ?? t._id ?? ''] || 0) > 0;
            });
            
            if (otherPrimarySelected) {
                Swal.fire({
                    icon: 'error',
                    title: 'Selection Error',
                    text: 'You can only select one type of primary pass at a time.',
                });
                return;
            }
            
              let hasPastPrimaryTicket = false;
              for (const a of eventAttendees) {
                  const aUserId = a.userId?._id || a.userId?.id || a.userId || (a.bookingId && (a.bookingId.userId?._id || a.bookingId.userId));
                  if (aUserId === selectedUserId) {
                      const aTicketId = a.ticketId?._id || a.ticketId?.id || a.ticketId;
                      const relatedTicket = activeTickets.find((t: any) => t._id === aTicketId || t.id === aTicketId);
                      const tGroupId = (relatedTicket?.groupId as any)?._id || relatedTicket?.groupId || ((a.ticketId?.groupId as any)?._id || a.ticketId?.groupId);
                      const isRelAccPerson = (relatedTicket as any)?.ticketName?.toLowerCase().includes('accompany') || (relatedTicket as any)?.name?.toLowerCase().includes('accompany');
                      if ((tGroupId && tGroupId !== accPersonGroupId) && !isRelAccPerson) {
                          hasPastPrimaryTicket = true;
                          break;
                      }
                  }
              }
              if (hasPastPrimaryTicket) {
                  Swal.fire({
                      icon: 'warning',
                      title: 'Attention!',
                      text: 'You have already booked a Primary pass for this event. You can only buy an Accompanying Person Pass.',
                  });
                  return;
              }
            
            const currentQty = ticketSelections[ticketId] || 0;
            if (currentQty + delta > 1) {
                Swal.fire({
                    icon: 'error',
                    title: 'Limit Exceeded',
                    text: 'You can only buy one primary pass per booking.',
                });
                return;
            }

        }
      }
    }

    setTicketSelections(prev => {
      const current = prev[ticketId] || 0;
      const newQty = current + delta;
      if (newQty < 0) return prev;
      if (newQty > maxQty) return prev; // Optionally show alert
      
      return { ...prev, [ticketId]: newQty };
    });
  };

  const handleNextStep1 = () => {
    if (!selectedEventId || !selectedUserId) {
      Swal.fire("Error", "Please select both an event and a user first", "error");
      return;
    }

    if (eventRegClosed && !isEdit) {
      Swal.fire({
        icon: 'warning',
        title: 'Registration Closed',
        text: `Online registration for this event closed on ${regCloseFormatted}.`,
      });
      return;
    }
    
    const totalSelected = Object.values(ticketSelections).reduce((a, b) => a + b, 0);
    if (totalSelected === 0) {
      Swal.fire("Error", "Please select at least one pass", "error");
      return;
    }
    
    // Validation on selected tickets before proceeding
    const selectedTicketObjects = activeTickets.filter(t => (ticketSelections[t.id ?? t._id ?? ''] || 0) > 0);
    
    let primaryPassCount = 0;
    let accPersonCount = 0;
    const accPersonGroupId = process.env.NEXT_PUBLIC_ACCOMPANYING_PERSON_GROUP_ID;

    for (const t of selectedTicketObjects) {
        const ticketGroupId = typeof t.groupId === 'object' && t.groupId !== null
            ? (t.groupId as any)._id
            : t.groupId;
            
        const isAccName = (t as any).ticketName?.toLowerCase().includes('accompany') || (t as any).name?.toLowerCase().includes('accompany');
        if (ticketGroupId === accPersonGroupId || isAccName || !ticketGroupId) {
            accPersonCount++;
        }
        
        const isPrimaryPass = (ticketGroupId && ticketGroupId !== accPersonGroupId) && !isAccName;
        if (isPrimaryPass) {
            primaryPassCount++;
            

        }
    }

    if (primaryPassCount > 1) {
        Swal.fire({
            icon: 'error',
            title: 'Selection Error',
            text: 'You can only select one type of primary pass at a time.',
        });
        return;
    }
    
    let hasPastPrimaryTicket = false;
    for (const a of eventAttendees) {
        const aUserId = a.userId?._id || a.userId?.id || a.userId || (a.bookingId && (a.bookingId.userId?._id || a.bookingId.userId));
        if (aUserId === selectedUserId) {
            const aTicketId = a.ticketId?._id || a.ticketId?.id || a.ticketId;
            const relatedTicket = activeTickets.find((t: any) => t._id === aTicketId || t.id === aTicketId);
            const ticketGroupId = (relatedTicket?.groupId as any)?._id || relatedTicket?.groupId || ((a.ticketId?.groupId as any)?._id || a.ticketId?.groupId);
            const isRelAccPerson = (relatedTicket as any)?.ticketName?.toLowerCase().includes('accompany') || (relatedTicket as any)?.name?.toLowerCase().includes('accompany');
            if ((ticketGroupId && ticketGroupId !== accPersonGroupId) && !isRelAccPerson) {
                hasPastPrimaryTicket = true;
                break;
            }
        }
    }

    if (accPersonCount > 0 && primaryPassCount === 0) {
        if (!hasPastPrimaryTicket) {
            Swal.fire({
                icon: 'warning',
                title: 'Attention!',
                text: 'You must select at least one Primary pass (e.g. Member Pass) to buy an Accompanying Person ticket.',
            });
            return;
        }
    }
    
    // Initialize attendees array for Step 2 based on quantity
    let userAssigned = false;
    const newAttendees: any = { ...attendees };
    const userName = selectedUser?.name || 
      ((selectedUser as any)?.firstName ? `${(selectedUser as any).firstName} ${(selectedUser as any).lastName || ''}`.trim() : '') ||
      `${billingInfo.firstName} ${billingInfo.lastName}`.trim();

    // Process primary tickets (Member, Non-member, Resident) FIRST, then Accompanying person tickets
    const sortedIds = Object.keys(ticketSelections)
      .filter(id => ticketSelections[id] > 0)
      .sort((a, b) => {
        const ticketA = tickets.find(t => t._id === a || t.id === a);
        const ticketB = tickets.find(t => t._id === b || t.id === b);
        const isAccA = isAccompanyingTicket(ticketA);
        const isAccB = isAccompanyingTicket(ticketB);
        if (!isAccA && isAccB) return -1;
        if (isAccA && !isAccB) return 1;
        return 0;
      });

    sortedIds.forEach(ticketId => {
      const qty = ticketSelections[ticketId];
      if (qty <= 0) return;
      const ticket = activeTickets.find(t => t.id === ticketId || t._id === ticketId) || tickets.find(t => t._id === ticketId || t.id === ticketId);
      const isAcc = isAccompanyingTicket(ticket);

      const existing = newAttendees[ticketId] || [];
      newAttendees[ticketId] = Array.from({ length: qty }).map((_, i) => {
        const item = existing[i] || { name: "", relation: "", is_waiver: "no", reason_waiver: "" };
        let prefillName = item.name || "";
        if (!isAcc && !userAssigned && (!prefillName || !prefillName.trim()) && userName) {
          prefillName = userName;
          userAssigned = true;
        } else if (!isAcc && prefillName && !userAssigned) {
          userAssigned = true;
        }
        return {
          ...item,
          name: prefillName
        };
      });
    });
    setAttendees(newAttendees);
    
    setStep(2);
  };

  const handleAttendeeChange = (ticketId: string, index: number, field: string, value: string) => {
    const ticket = tickets.find(t => t._id === ticketId || t.id === ticketId);
    const isAcc = isAccompanyingTicket(ticket);

    setAttendees(prev => {
      const updated = [...(prev[ticketId] || [])];
      const currentItem = { ...(updated[index] || { name: "", age: "", relation: "", is_waiver: "no", reason_waiver: "" }) };
      
      if (field === 'is_waiver') {
        const isYes = value === 'yes';
        const defaultReason = isYes 
          ? (!isAcc ? `${agedAboveLimit} & Above` : `${underAgeLimit} OR Below`)
          : '';
        currentItem.is_waiver = value;
        currentItem.reason_waiver = isYes ? (currentItem.reason_waiver || defaultReason) : '';
      } else if (field === 'age') {
        const ageNum = parseInt(value, 10);
        currentItem.age = value;
        if (!isNaN(ageNum)) {
          if (!isAcc) {
            if (ageNum >= agedAboveLimit) {
              currentItem.is_waiver = 'yes';
              currentItem.reason_waiver = currentItem.reason_waiver || `${agedAboveLimit} & Above`;
            } else {
              currentItem.is_waiver = 'no';
              currentItem.reason_waiver = '';
            }
          } else {
            if (ageNum <= underAgeLimit && ageNum > 0) {
              currentItem.is_waiver = 'yes';
              currentItem.reason_waiver = currentItem.reason_waiver || `${underAgeLimit} OR Below`;
            } else {
              currentItem.is_waiver = 'no';
              currentItem.reason_waiver = '';
            }
          }
        }
      } else {
        currentItem[field] = value;
      }
      updated[index] = currentItem;
      return { ...prev, [ticketId]: updated };
    });
  };

  const calculateSubtotal = (ticketId: string) => {
    const qty = ticketSelections[ticketId] || 0;
    const ticket = tickets.find(t => t._id === ticketId || t.id === ticketId);
    if (!ticket || qty <= 0) return 0;
    
    let total = 0;
    for (let i = 0; i < qty; i++) {
      const attendee = attendees[ticketId]?.[i];
      const info = getTicketInfoForAttendeeItem(ticket, attendee);
      total += info.finalPrice;
    }
    return total;
  };

  const appliedAccommodationCharge = includeAccommodation ? accommodationCharges : 0;

  const calculateTicketTotal = () => {
    let total = 0;
    Object.keys(ticketSelections).forEach(id => {
      total += calculateSubtotal(id);
    });
    return total;
  };

  const calculateTotal = () => {
    return calculateTicketTotal() + appliedAccommodationCharge;
  };

  const openPaymentModal = () => {
    if (!selectedUserId) {
      Swal.fire("Error", "Please select a user", "error");
      return;
    }

    let allValid = true;
    let firstErrorFieldId = "";
    const newErrors: any = {};
    
    Object.keys(ticketSelections).forEach(ticketId => {
      if (ticketSelections[ticketId] > 0) {
        const ticket = activeTickets.find(t => t.id === ticketId || t._id === ticketId) || tickets.find(t => t._id === ticketId || t.id === ticketId);
        const isAcc = isAccompanyingTicket(ticket);
            
        attendees[ticketId]?.forEach((att, idx) => {
          if (!newErrors[ticketId]) newErrors[ticketId] = {};
          if (!newErrors[ticketId][idx]) newErrors[ticketId][idx] = {};
          
          if (!att.name || !att.name.trim()) {
            allValid = false;
            newErrors[ticketId][idx].name = "Name is required";
            if (!firstErrorFieldId) firstErrorFieldId = `name-${ticketId}-${idx}`;
          }
        });
      }
    });

    setAttendeeErrors(newErrors);

    if (!allValid) {
      if (firstErrorFieldId) {
        setTimeout(() => {
          const el = document.getElementById(firstErrorFieldId);
          if (el) el.focus();
        }, 100);
      }
      return;
    }

    if (calculateTotal() === 0) {
      handleSubmit();
      return;
    }

    setShowPaymentModal(true);
  };

  const handleSubmit = async () => {
    setIsSubmitting(true);
    setShowPaymentModal(false);

    const payloadTickets = sortedSelectedTicketIds
      .flatMap(id => {
        const ticket = tickets.find(t => t._id === id || t.id === id);
        if (!ticket) return [];
        
        const qty = ticketSelections[id];
        const attList = attendees[id] || [];

        // Group attendees by finalName and finalPrice
        const groupsMap: { [key: string]: { name: string; price: number; attendees: any[] } } = {};

        for (let i = 0; i < qty; i++) {
          const attendee = attList[i] || { name: "" };
          const info = getTicketInfoForAttendeeItem(ticket, attendee);
          const key = `${info.finalName}_${info.finalPrice}`;

          if (!groupsMap[key]) {
            groupsMap[key] = {
              name: info.finalName,
              price: info.finalPrice,
              attendees: []
            };
          }

          groupsMap[key].attendees.push({
            name: attendee.name,
            age: attendee.age || (info.ageNum ? String(info.ageNum) : ""),
            relation: attendee.relation || "",
            reason_waiver: attendee.reason_waiver || (attendee.is_waiver === 'yes' ? (!info.isAcc ? `${agedAboveLimit} & Above` : `${underAgeLimit} OR Below`) : "")
          });
        }

        return Object.values(groupsMap).map(grp => ({
          ticketId: id,
          ticketName: grp.name,
          price: grp.price,
          quantity: grp.attendees.length,
          attendees: grp.attendees
        }));
      });

    const finalTransactionRef = transactionNumber.trim() ? transactionNumber : `REF-${Date.now()}`;
    const totalAmount = calculateTotal();
    const isFree = totalAmount === 0;
    const finalPaymentStatus = isFree ? "Free" : "Completed";
    const finalPaymentMethod = isFree ? "Free" : paymentMode;

    const payload = {
      eventId: selectedEventId,
      userId: selectedUserId,
      billingInfo: {
        firstName: billingInfo.firstName || "Unknown",
        lastName: billingInfo.lastName,
        email: billingInfo.email,
        phone: billingInfo.phone
      },
      tickets: payloadTickets,
      includeAccommodation: Boolean(includeAccommodation && appliedAccommodationCharge > 0),
      accommodationCharges: appliedAccommodationCharge,
      paymentMethod: finalPaymentMethod,
      transactionRef: finalTransactionRef,
      totalAmount: totalAmount,
      paymentStatus: finalPaymentStatus,
      bookingStatus: "Confirmed",
      transactionData: {
        description: `Admin Booking for ${selectedEvent?.title || 'Event'}`,
        paymentMethod: finalPaymentMethod,
        amount: totalAmount,
        includeAccommodation: Boolean(includeAccommodation && appliedAccommodationCharge > 0),
        accommodationCharges: appliedAccommodationCharge,
        userId: selectedUserId,
        eventId: selectedEventId,
        transactionRef: finalTransactionRef,
        status: "Success"
      }
    };

    try {
      if (isEdit) {
        await dispatch(updateBooking({ id: id!, payload })).unwrap();
        Swal.fire("Success", "Booking updated successfully!", "success").then(() => {
          router.push("/admin/bookings");
        });
      } else {
        const newBooking = await dispatch(createBooking(payload)).unwrap();
        
        // Prepare provisional transaction for InvoiceTemplate
        const provisionalTxn = {
          id: newBooking._id || newBooking.id || "pending",
          transactionRef: finalTransactionRef,
          date: dayjs().format('DD MMMM YYYY, hh:mm A'),
          description: payload.transactionData.description,
          paymentMethod: payload.paymentMethod,
          amount: `₹ ${totalAmount}`,
          status: payload.paymentStatus,
          type: "Event Ticket",
          eventName: selectedEvent?.title,
          eventStartDate: selectedEvent?.startDate || null,
          includeAccommodation: Boolean(includeAccommodation && appliedAccommodationCharge > 0),
          accommodationCharges: appliedAccommodationCharge,
          billingInfo: payload.billingInfo,
          user: {
            name: `${billingInfo.firstName} ${billingInfo.lastName}`.trim() || selectedUser?.name || ((selectedUser as any)?.firstName ? `${(selectedUser as any).firstName} ${(selectedUser as any).lastName || ''}`.trim() : '') || "",
            firstName: billingInfo.firstName,
            lastName: billingInfo.lastName,
            email: billingInfo.email || selectedUser?.email || "",
            phone: billingInfo.phone || selectedUser?.mobile || (selectedUser as any)?.phone || "",
            memberId: selectedUser?.memberId || ""
          },
          tickets: payloadTickets.map(t => ({
            name: t.ticketName || "Event Ticket",
            quantity: t.quantity,
            unitPrice: `₹ ${Number(t.price).toFixed(2)}`,
            totalPrice: `₹ ${Number(t.price * t.quantity).toFixed(2)}`
          })),
          quantity: payloadTickets.reduce((sum, t) => sum + t.quantity, 0),
          unitPrice: `₹ ${totalAmount}`,
        };
        
        setDownloadingTxn(provisionalTxn);

        // Fetch attendees for this booking to get all attendees
        let bookingAtts: any[] = [];
        try {
          const allAttendees = await dispatch(fetchEventAttendees()).unwrap();
          const bId = newBooking._id || newBooking.id;
          bookingAtts = allAttendees.filter((a: any) => {
            const abId = a.bookingId?._id || a.bookingId?.id || a.bookingId;
            return abId === bId;
          }).map((a: any) => {
            const match = payloadTickets.find(pt => pt.attendees.some((pa: any) => pa.name === a.name));
            if (match) {
              const matchedAtt = match.attendees.find((pa: any) => pa.name === a.name);
              return { 
                ...a, 
                ticketName: match.ticketName, 
                ticketPrice: match.price,
                date_of_birth: a.date_of_birth || matchedAtt?.date_of_birth,
                age: a.age || matchedAtt?.age,
                relation: a.relation || matchedAtt?.relation
              };
            }
            return a;
          });
          setDownloadingTickets(bookingAtts);
        } catch (err) {
          console.error("Failed to fetch attendees for ticket generation", err);
        }

        setTimeout(async () => {
          const element = document.getElementById("admin-invoice-template-container");
          const token = typeof window !== 'undefined' ? localStorage.getItem('token') || sessionStorage.getItem('token') : null;
          
          if (provisionalTxn.id !== "pending") {
            let pdfBase64: string | undefined;
            if (element) {
              try {
                const canvas = await html2canvas(element, { scale: 2, useCORS: true, allowTaint: true, windowWidth: 800, logging: false });
                const imgData = canvas.toDataURL("image/jpeg", 0.85);
                const pdf = new jsPDF("p", "mm", "a4");
                const pdfWidth = pdf.internal.pageSize.getWidth();
                const pdfHeight = (canvas.height * pdfWidth) / canvas.width;
                pdf.addImage(imgData, "JPEG", 0, 0, pdfWidth, pdfHeight, undefined, "FAST");
                const generated = pdf.output('datauristring');
                if (generated.length <= 750_000) {
                  pdfBase64 = generated;
                }
              } catch (captureErr) {
                console.warn("Failed to capture admin invoice PDF, falling back to backend PDF:", captureErr);
              }
            }

            const sendInvoiceReq = async (bodyObj: Record<string, unknown>) => {
              const res = await fetch(`${API_URL}/admin/bookings/${provisionalTxn.id}/resend-invoice`, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  ...(token ? { Authorization: `Bearer ${token}` } : {})
                },
                body: JSON.stringify(bodyObj)
              });
              if (!res.ok) throw new Error(`HTTP ${res.status}`);
              return res;
            };

            try {
              await sendInvoiceReq(pdfBase64 ? { pdfBase64 } : {});
            } catch (err) {
              if (pdfBase64) {
                try {
                  await sendInvoiceReq({});
                } catch (retryErr) {
                  console.error("Failed to resend admin invoice PDF on fallback:", retryErr);
                }
              } else {
                console.error("Failed to generate/upload admin invoice PDF", err);
              }
            }
          }
          
          // Generate and send tickets for attendees
          for (const att of bookingAtts) {
            const attId = att._id || att.id;
            const ticketEl = document.getElementById(`admin-ticket-template-${attId}`);
            if (ticketEl) {
              try {
                const canvas = await html2canvas(ticketEl, { scale: 2, useCORS: true, allowTaint: true, windowWidth: 800, logging: true });
                const imgData = canvas.toDataURL("image/png");
                const pdf = new jsPDF("p", "mm", "a4");
                const pdfWidth = pdf.internal.pageSize.getWidth();
                const pdfHeight = (canvas.height * pdfWidth) / canvas.width;
                pdf.addImage(imgData, "PNG", 0, 0, pdfWidth, pdfHeight);
                const pdfBase64 = pdf.output('datauristring');
                
                await fetch(`${API_URL}/admin/attendees/${attId}/resend-ticket`, {
                  method: 'POST',
                  headers: { 
                    'Content-Type': 'application/json',
                    ...(token ? { Authorization: `Bearer ${token}` } : {})
                  },
                  body: JSON.stringify({ ticketPdfBase64: pdfBase64 })
                });
              } catch (err) {
                console.error(`Failed to generate/upload ticket PDF for attendee ${attId}`, err);
              }
            }
          }
          
          Swal.fire("Success", "Booking created successfully!", "success").then(() => {
            router.push("/admin/bookings");
          });
        }, 2000);
      }
    } catch (err: any) {
      Swal.fire("Error", err || `Failed to ${isEdit ? "update" : "create"} booking`, "error");
      setIsSubmitting(false);
    }
  };

  if (isFetching) {
    return (
      <Card className="border-0 shadow-sm mb-4">
        <CardBody className="p-5 text-center">
          <div className="spinner-border text-primary" role="status">
            <span className="visually-hidden">Loading...</span>
          </div>
          <p className="mt-3 text-muted">Loading booking details...</p>
        </CardBody>
      </Card>
    );
  }

  if (!mounted) {
    return null;
  }

  return (
    <div>
      <Card className="border-0 shadow-sm mb-4">
        <CardBody className="p-4">
          <p className="text-muted mb-4">
            {isEdit ? "Update booking details below." : "Add booking details below to create a new booking quickly and easily."}
          </p>

          {step === 1 && (
            <div className="mb-4">
              <Row>
                <Col md={8}>
                  <Form.Group className="mb-4">
                    <Form.Label>Select Event</Form.Label>
                    <Select
                      options={events
                        .filter((e: any) => {
                          if (e.status !== 'Upcoming') return false;
                          if (!e.registrationOpen) return false;
                          return new Date(e.registrationOpen) <= new Date();
                        })
                        .map((e: any) => ({ value: e._id || e.id, label: e.title }))}
                      value={events.map((e: any) => ({ value: e._id || e.id, label: e.title })).find(opt => opt.value === selectedEventId) || null}
                      onChange={(selected: any) => setSelectedEventId(selected?.value || null)}
                      placeholder="Select Event"
                      isClearable
                      isDisabled={isEdit}
                      styles={{
                        control: (base) => ({
                          ...base,
                          padding: "4px",
                          borderColor: "#dee2e6",
                          backgroundColor: isEdit ? "#f8f9fa" : base.backgroundColor
                        })
                      }}
                    />
                  </Form.Group>
                </Col>
                <Col md={4}>
                  <Form.Group className="mb-4">
                    <Form.Label>Select User</Form.Label>
                    <Select
                      options={filteredUsers.map((u: any) => ({ value: u.id || u._id, label: `${u.name} (${u.email})` }))}
                      value={users.map((u: any) => ({ value: u.id || u._id, label: `${u.name} (${u.email})` })).find(opt => opt.value === selectedUserId) || null}
                      onChange={(selected: any) => setSelectedUserId(selected?.value || null)}
                      placeholder="Select User"
                      isClearable
                      isDisabled={isEdit}
                      styles={{
                        control: (base) => ({
                          ...base,
                          padding: "4px",
                          borderColor: "#dee2e6",
                          backgroundColor: isEdit ? "#f8f9fa" : base.backgroundColor
                        })
                      }}
                    />
                  </Form.Group>
                </Col>
              </Row>
              
              {(selectedEventId && selectedUserId) && (
                <div className="mt-4">
                  {eventRegClosed && !isEdit ? (
                    <Alert variant="danger" className="d-flex align-items-center gap-3 p-4">
                      <i className="bi bi-calendar-x fs-1 text-danger"></i>
                      <div>
                        <h5 className="fw-bold mb-1 text-danger">Registration Closed</h5>
                        <p className="mb-0 text-muted">
                          Online registration for this event closed on {regCloseFormatted}.
                        </p>
                      </div>
                    </Alert>
                  ) : activeTickets.length === 0 ? (
                    <Alert variant="warning">No tickets available for this event.</Alert>
                  ) : (
                    <div className="ticket-list">
                      {activeTickets.map(ticket => {
                        const status = getTicketDateStatus(ticket, selectedEvent);
                        const isDisabled = !status.isCartAvailable;
                        const ticketId = (ticket._id || ticket.id) as string;
                        const qty = ticketSelections[ticketId] || 0;

                        return (
                        <Card key={ticketId} className={`mb-4 border-0 shadow-sm ${isDisabled ? 'bg-light opacity-75' : 'bg-light'}`}>
                          <CardBody className="p-4">
                            <div className="d-flex justify-content-between align-items-start mb-3">
                              <div>
                                <h6 className="fw-bold m-0 fs-16 text-dark">
                                  {ticket.ticketName} <span className="text-muted fw-normal fs-14">({status.remaining} seats remaining)</span>
                                </h6>
                                {status.isUpcoming && (
                                  <div className="small mt-1 text-primary fw-semibold">
                                    <Icon icon="lucide:calendar" className="me-1" /> For Registration (Starts {status.startFormatted} )
                                  </div>
                                )}
                                {!status.isUpcoming && (status.ticketCloseFormatted || status.endFormatted) && (
                                  <div className="text-muted small mt-1">
                                    For Registration (Till {status.ticketCloseFormatted || status.endFormatted} )
                                  </div>
                                )}
                                {status.isSoldOut && (
                                  <div className="small mt-1 text-danger fw-bold">
                                    Registration Closed
                                  </div>
                                )}
                              </div>
                              {isDisabled && (
                                <span className="badge bg-secondary">
                                  {status.isSoldOut ? "Registration Closed" : status.isUpcoming ? "Registration Open" : "Registration Closed"}
                                </span>
                              )}
                            </div>
                            <hr className="mb-4"/>
                            <Row className="align-items-center">
                              <Col md={4} className="mb-3 mb-md-0">
                                <div className="text-muted small mb-2">Ticket Price:</div>
                                <div className="fw-bold fs-15">₹{(ticket.ticketPrice || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</div>
                              </Col>
                              <Col md={4} className="d-flex justify-content-center mb-3 mb-md-0">
                                <div>
                                  <div className="text-muted small mb-2 text-center">Quantity</div>
                                  <InputGroup style={{ width: "130px" }}>
                                    <Button 
                                      variant="outline-secondary" 
                                      className="bg-white"
                                      onClick={() => handleTicketQuantityChange(ticketId, -1, ticket.maxQuantity || 10)}
                                      disabled={qty <= 0}
                                    >-</Button>
                                    <Form.Control 
                                      className="text-center bg-white" 
                                      readOnly 
                                      value={qty} 
                                      disabled={isDisabled && qty === 0}
                                    />
                                    <Button 
                                      variant="outline-secondary" 
                                      className="bg-white"
                                      onClick={() => handleTicketQuantityChange(ticketId, 1, Math.min(ticket.maxQuantity || 10, status.remaining))}
                                      disabled={isDisabled || qty >= Math.min(ticket.maxQuantity || 10, status.remaining)}
                                    >+</Button>
                                  </InputGroup>
                                </div>
                              </Col>
                              <Col md={4} className="text-md-end text-center mt-3 mt-md-0">
                                <div className="text-muted small mb-2">Subtotal:</div>
                                <div className="fw-bold fs-15">₹{calculateSubtotal(ticketId).toLocaleString(undefined, { minimumFractionDigits: 2 })}</div>
                              </Col>
                            </Row>
                            {(status.bookingCloseFormatted || regCloseFormatted) && (
                              <div className="text-muted small mt-3 pt-2 border-top d-flex justify-content-between align-items-center" style={{ fontSize: "0.8rem" }}>
                                <span><Icon icon="lucide:clock" className="me-1" /> Registration Would be Close After {status.bookingCloseFormatted || regCloseFormatted}</span>
                              </div>
                            )}
                          </CardBody>
                        </Card>
                        );
                      })}
                    </div>
                  )}

                  {activeTickets.length > 0 && !eventRegClosed && (
                    <>
                      <div className="d-flex justify-content-between align-items-center mt-4 border-top pt-3">
                        <h5 className="fw-bold text-dark m-0">
                          Total Quantity: {Object.values(ticketSelections).reduce((a, b) => a + b, 0)}
                        </h5>
                        <h5 className="fw-bold text-dark m-0">
                          Total Price: ₹{calculateTicketTotal().toLocaleString(undefined, { minimumFractionDigits: 2 })}
                        </h5>
                      </div>
                      <div className="p-3 rounded-2 border bg-light mt-3">
                        <Form.Check
                          type="checkbox"
                          id="adminAccommodationCheckbox"
                          checked={includeAccommodation}
                          onChange={(e) => setIncludeAccommodation(e.target.checked)}
                          label={
                            <span className="text-dark">
                              <strong style={{ whiteSpace: "pre-line" }}>{getAccommodationChargeLabel(selectedEvent?.startDate)}</strong>{" "}
                              <span className="fw-bold text-primary">
                                ₹{accommodationCharges.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                              </span>
                            </span>
                          }
                        />
                      </div>
                      <div className="d-flex justify-content-between align-items-center mt-3 p-2 rounded-2 bg-primary bg-opacity-10 border border-primary border-opacity-25">
                        <h5 className="fw-bold text-dark m-0">Net Amount:</h5>
                        <h5 className="fw-bold text-primary m-0">
                          ₹{calculateTotal().toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                        </h5>
                      </div>
                    </>
                  )}
                </div>
              )}

              <div className="d-flex justify-content-end gap-2 border-top pt-4 mt-4">
                <Button variant="light" onClick={() => router.push("/admin/bookings")}>Back</Button>
                <Button variant="primary" onClick={handleNextStep1} disabled={!selectedEventId || !selectedUserId || (eventRegClosed && !isEdit)}>Save & Next</Button>
              </div>
            </div>
          )}



          {step === 2 && (
            <div>
              <Row>
                <Col lg={8}>
                  <h6 className="fw-bold mb-3">Billing Information</h6>
                  <Card className="mb-4 border-0 shadow-sm bg-light">
                    <CardBody className="p-4">
                      <Row>
                        <Col md={6} className="mb-3">
                          <div className="text-muted small mb-1">Name</div>
                          <div className="fw-medium">{(billingInfo.firstName || billingInfo.lastName) ? `${billingInfo.firstName} ${billingInfo.lastName}` : "N/A"}</div>
                        </Col>
                        <Col md={6} className="mb-3">
                          <div className="text-muted small mb-1">Email</div>
                          <div className="fw-medium">{billingInfo.email || "N/A"}</div>
                        </Col>
                        <Col md={6}>
                          <div className="text-muted small mb-1">Phone</div>
                          <div className="fw-medium">{billingInfo.phone || "N/A"}</div>
                        </Col>
                      </Row>
                    </CardBody>
                  </Card>

                  <h6 className="fw-bold mb-3">Attendee Details</h6>
                  {(() => {
                    let globalAttendeeIndex = 0;
                    return sortedSelectedTicketIds.map(ticketId => {
                      const qty = ticketSelections[ticketId];
                      if (qty <= 0) return null;
                      const ticket = tickets.find(t => t._id === ticketId || t.id === ticketId);
                      const isAccompanyingPerson = isAccompanyingTicket(ticket);

                      return Array.from({ length: qty }).map((_, idx) => {
                        globalAttendeeIndex++;
                        const att = attendees[ticketId]?.[idx];
                        const info = getTicketInfoForAttendeeItem(ticket, att);
                        const displayTitle = info.shouldShowAge && att?.age
                          ? `${info.cleanBase} (Aged ${att.age})`
                          : info.cleanBase;

                        return (
                          <div key={`${ticketId}-${idx}`} className="mb-4 p-3 border rounded">
                            <div className="d-flex justify-content-between align-items-center mb-3">
                              <Form.Label className="fw-medium text-dark mb-0">
                                Attendee {globalAttendeeIndex} ({displayTitle})
                              </Form.Label>
                            {info.shouldShowAge && (
                              <span className="badge bg-success-subtle text-success border border-success-subtle rounded-pill px-2 py-1 fs-12">
                                Free Pass
                              </span>
                            )}
                          </div>
                          <Row>
                            {!isAccompanyingPerson ? (
                              <>
                                <Col md={6} className="mb-3">
                                  <Form.Label className="text-danger small">* <span className="text-dark">Full Name</span></Form.Label>
                                  <Form.Control 
                                    id={`name-${ticketId}-${idx}`}
                                    placeholder="Enter Full Name" 
                                    value={attendees[ticketId]?.[idx]?.name || ""}
                                    onChange={e => {
                                      handleAttendeeChange(ticketId, idx, 'name', e.target.value);
                                      if (attendeeErrors[ticketId]?.[idx]?.name) {
                                        setAttendeeErrors((prev: any) => ({ ...prev, [ticketId]: { ...prev[ticketId], [idx]: { ...prev[ticketId]?.[idx], name: undefined } } }));
                                      }
                                    }}
                                    isInvalid={!!attendeeErrors[ticketId]?.[idx]?.name}
                                  />
                                  {attendeeErrors[ticketId]?.[idx]?.name && <div className="text-danger small mt-1">{attendeeErrors[ticketId][idx].name}</div>}
                                </Col>
                                <Col md={6} className="mb-3">
                                  <Form.Label className="small text-dark d-block">Age (Below{agedAboveLimit} | {agedAboveLimit} & Above)</Form.Label>
                                  <div className="d-flex align-items-center gap-3 pt-2">
                                    <Form.Check 
                                      type="radio"
                                      id={`age-no-${ticketId}-${idx}`}
                                      name={`age-waiver-${ticketId}-${idx}`}
                                      label={`Below ${agedAboveLimit}`}
                                      checked={attendees[ticketId]?.[idx]?.is_waiver !== 'yes'}
                                      onChange={() => handleAttendeeChange(ticketId, idx, 'is_waiver', 'no')}
                                    />
                                    <Form.Check 
                                      type="radio"
                                      id={`age-yes-${ticketId}-${idx}`}
                                      name={`age-waiver-${ticketId}-${idx}`}
                                      label={`${agedAboveLimit} & Above`}
                                      checked={attendees[ticketId]?.[idx]?.is_waiver === 'yes'}
                                      onChange={() => handleAttendeeChange(ticketId, idx, 'is_waiver', 'yes')}
                                    />
                                  </div>
                                </Col>
                                {aboveAgeNote && (
                                  <Col md={12} className="mb-2">
                                    <div className="text-muted small">
                                      <strong>Note: </strong>{aboveAgeNote}
                                    </div>
                                  </Col>
                                )}
                              </>
                            ) : (
                              <>
                                <Col md={5} className="mb-3">
                                  <Form.Label className="text-danger small">* <span className="text-dark">Full Name</span></Form.Label>
                                  <Form.Control 
                                    id={`name-${ticketId}-${idx}`}
                                    placeholder="Enter Full Name" 
                                    value={attendees[ticketId]?.[idx]?.name || ""}
                                    onChange={e => {
                                      handleAttendeeChange(ticketId, idx, 'name', e.target.value);
                                      if (attendeeErrors[ticketId]?.[idx]?.name) {
                                        setAttendeeErrors((prev: any) => ({ ...prev, [ticketId]: { ...prev[ticketId], [idx]: { ...prev[ticketId]?.[idx], name: undefined } } }));
                                      }
                                    }}
                                    isInvalid={!!attendeeErrors[ticketId]?.[idx]?.name}
                                  />
                                  {attendeeErrors[ticketId]?.[idx]?.name && <div className="text-danger small mt-1">{attendeeErrors[ticketId][idx].name}</div>}
                                </Col>
                                <Col md={3} className="mb-3">
                                  <Form.Label className="small text-dark">Relation</Form.Label>
                                  <Form.Control 
                                    id={`relation-${ticketId}-${idx}`}
                                    placeholder="e.g. Spouse, Child" 
                                    value={attendees[ticketId]?.[idx]?.relation || ""}
                                    onChange={e => {
                                      handleAttendeeChange(ticketId, idx, 'relation', e.target.value);
                                    }}
                                  />
                                </Col>
                                <Col md={4} className="mb-3">
                                  <Form.Label className="small text-dark d-block">Age (Above  {underAgeLimit} | {underAgeLimit} OR Below)</Form.Label>
                                  <div className="d-flex align-items-center gap-3 pt-2">
                                    <Form.Check 
                                      type="radio"
                                      id={`age-no-${ticketId}-${idx}`}
                                      name={`age-waiver-${ticketId}-${idx}`}
                                      label={`Above ${underAgeLimit}`}
                                      checked={attendees[ticketId]?.[idx]?.is_waiver !== 'yes'}
                                      onChange={() => handleAttendeeChange(ticketId, idx, 'is_waiver', 'no')}
                                    />
                                    <Form.Check 
                                      type="radio"
                                      id={`age-yes-${ticketId}-${idx}`}
                                      name={`age-waiver-${ticketId}-${idx}`}
                                      label={`${underAgeLimit} OR Below`}
                                      checked={attendees[ticketId]?.[idx]?.is_waiver === 'yes'}
                                      onChange={() => handleAttendeeChange(ticketId, idx, 'is_waiver', 'yes')}
                                    />
                                  </div>
                                </Col>
                                {underAgeNote && (
                                  <Col md={12} className="mb-2">
                                    <div className="text-muted small">
                                      <strong>Note: </strong>{underAgeNote}
                                    </div>
                                  </Col>
                                )}
                              </>
                            )}
                          </Row>
                        </div>
                      );
                    });
                  });
                })()}
                </Col>
                
                <Col lg={4}>
                  <Card className="border-0 bg-light h-100">
                    <CardBody className="p-4">
                      <h5 className="fw-bold mb-4">{selectedEvent?.title}</h5>
                      
                      <div className="d-flex align-items-center mb-2 text-muted small">
                        <Icon icon="calendar" className="fs-14 me-2 flex-shrink-0" />
                        <span>
                          {selectedEvent?.startDate ? dayjs(selectedEvent.startDate).format("MMMM D, YYYY") : "TBA"}
                          {selectedEvent?.startTime ? ` at ${selectedEvent.startTime}` : ""}
                        </span>
                      </div>
                      <div className="d-flex align-items-start mb-4 text-muted small">
                        <Icon 
                          icon={selectedEvent?.eventType === 'Online' ? "video" : "map-pin"} 
                          className="fs-14 me-2 flex-shrink-0 mt-1" 
                        />
                        <span style={{ wordBreak: 'break-all' }}>
                          {selectedEvent?.eventType === 'Online' 
                            ? (selectedEvent.onlinePlatformUrl || "") 
                            : (selectedEvent?.venueLocation || "")}
                        </span>
                      </div>

                      <hr className="my-4" style={{ borderColor: "#dee2e6" }} />

                      <h6 className="fw-bold mb-3">Booking Summary</h6>
                      
                      {Object.keys(ticketSelections).flatMap(ticketId => {
                        const qty = ticketSelections[ticketId];
                        if (qty <= 0) return [];
                        const ticket = tickets.find(t => t._id === ticketId || t.id === ticketId);
                        if (!ticket) return [];

                        const grouped: { [key: string]: { name: string; price: number; quantity: number } } = {};
                        for (let i = 0; i < qty; i++) {
                          const attendee = attendees[ticketId]?.[i];
                          const info = getTicketInfoForAttendeeItem(ticket, attendee);
                          const key = `${info.finalName}_${info.finalPrice}`;
                          if (!grouped[key]) {
                            grouped[key] = { name: info.finalName, price: info.finalPrice, quantity: 0 };
                          }
                          grouped[key].quantity += 1;
                        }

                        return Object.values(grouped).map((item, gIdx) => (
                          <div key={`summary-${ticketId}-${gIdx}`} className="mb-3 text-muted small">
                            <div className="d-flex justify-content-between mb-1">
                              <span>{item.name}</span>
                            </div>
                            <div className="d-flex justify-content-between">
                              <span>₹{item.price.toLocaleString(undefined, { minimumFractionDigits: 2 })} X {item.quantity}</span>
                              <span>₹{(item.price * item.quantity).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                            </div>
                          </div>
                        ));
                      })}

                      {appliedAccommodationCharge > 0 && (
                        <div className="mb-3 text-muted small">
                          <div className="d-flex justify-content-between">
                            <span style={{ whiteSpace: "pre-line" }}>{getAccommodationChargeLabel(selectedEvent?.startDate)}</span>
                            <span className="fw-semibold text-dark">
                              ₹{appliedAccommodationCharge.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                            </span>
                          </div>
                        </div>
                      )}

                      <hr className="my-4" style={{ borderColor: "#dee2e6" }} />
                      
                      <div className="d-flex justify-content-between fw-bold text-dark fs-5">
                        <span>Total</span>
                        <span>₹{calculateTotal().toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                      </div>
                    </CardBody>
                  </Card>
                </Col>
              </Row>

              <div className="d-flex justify-content-end gap-2 border-top pt-4 mt-4">
                <Button variant="light" onClick={() => setStep(1)}>Back</Button>
                <Button variant="primary" onClick={openPaymentModal} disabled={isSubmitting}>
                  {isSubmitting ? "Processing..." : isEdit ? "Update Booking" : "Complete Booking"}
                </Button>
              </div>
            </div>
          )}
        </CardBody>
      </Card>

      {/* Payment Modal */}
      <Modal show={showPaymentModal} onHide={() => setShowPaymentModal(false)} centered>
        <Modal.Header closeButton>
          <Modal.Title>Payment Details</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <Form.Group className="mb-3">
            <Form.Label>Payment Mode</Form.Label>
            <Form.Select 
              value={paymentMode} 
              onChange={(e) => setPaymentMode(e.target.value)}
            >
              <option value="Cash">Cash</option>
              <option value="Online">Online</option>
              <option value="UPI">UPI</option>
            </Form.Select>
          </Form.Group>
          {paymentMode !== 'Cash' && (
            <Form.Group className="mb-3">
              <Form.Label>Transaction Number</Form.Label>
              <Form.Control 
                type="text" 
                placeholder="Enter transaction number" 
                value={transactionNumber}
                onChange={(e) => setTransactionNumber(e.target.value)}
              />
            </Form.Group>
          )}
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" onClick={() => setShowPaymentModal(false)}>
            Cancel
          </Button>
          <Button 
            variant="primary" 
            onClick={handleSubmit} 
            disabled={paymentMode !== 'Cash' && !transactionNumber.trim()}
          >
            Confirm & Complete
          </Button>
        </Modal.Footer>
      </Modal>

      {downloadingTxn && (
        <div style={{ position: "absolute", left: "-9999px", top: "-9999px", width: "800px" }}>
          <InvoiceTemplate 
            transaction={downloadingTxn} 
            user={(downloadingTxn as any)?.user || { 
              name: `${billingInfo.firstName} ${billingInfo.lastName}`.trim() || selectedUser?.name || "", 
              firstName: billingInfo.firstName,
              lastName: billingInfo.lastName,
              email: billingInfo.email || selectedUser?.email || "", 
              phone: billingInfo.phone || selectedUser?.mobile || (selectedUser as any)?.phone || "", 
              memberId: selectedUser?.memberId || "" 
            }} 
            id="admin-invoice-template-container" 
          />
        </div>
      )}

      {downloadingTickets.length > 0 && (
        <div style={{ position: "absolute", left: "-9999px", top: "-9999px" }}>
          {downloadingTickets.map((att: any) => (
            <div key={att._id || att.id} id={`admin-ticket-template-${att._id || att.id}`}>
              <TicketTemplate 
                attendee={{
                  ...att,
                  ticketPrice: att.ticketPrice || 0,
                  paymentStatus: att.paymentStatus || att.bookingId?.paymentStatus || 'Completed',
                  ticketStatus: att.status || att.ticketStatus || 'Unused',
                  ticketId: att.ticketId?._id || att.ticketId?.id || att.ticketId || ''
                }} 
                eventDetails={selectedEvent} 
                user={{ name: `${billingInfo.firstName} ${billingInfo.lastName}`.trim() || "", email: billingInfo.email, phone: billingInfo.phone, memberId: selectedUser?.memberId || "" }} 
                bookingId={att.bookingId?._id || att.bookingId?.id || "N/A"} 
                pdfMode={true}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default BookingWizard;


