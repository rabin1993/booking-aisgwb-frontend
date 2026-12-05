"use client";

import React, { useState, useEffect } from 'react';
import AttendeeList, { Attendee, calculateAgeFromDob } from './AttendeeList';
import BookingSummary from './BookingSummary';
import { useRouter } from 'next/navigation';
import { useSettingsContext } from '@/context/useSettingsContext';
import { useDispatch, useSelector } from "react-redux";
import { AppDispatch, RootState } from "@/redux/store";
import { fetchFrontendEventById } from "@/redux/slices/frontEnd/eventSlice";
import { createCheckoutOrder, verifyCheckoutPayment } from "@/redux/slices/frontEnd/checkoutSlice";
import html2canvas from "html2canvas";
import jsPDF from "jspdf";
import { InvoiceTemplate } from "@/app/(frontEnd)/profile/components/InvoiceTemplate";
import { TicketTemplate } from "@/app/(frontEnd)/profile/components/TicketTemplate";
import dayjs from "dayjs";
import toast from 'react-hot-toast';

const CheckoutClient = () => {
    const [eventDetails, setEventDetails] = useState({
        title: "Loading event details...",
        date: "",
        venue: "",
        pricePerPerson: 0
    });
    
    const { setting } = useSettingsContext();
    const underAgeLimit = parseInt(setting('general.under_age', '10')) || 10;
    const agedAboveLimit = parseInt(setting('general.aged_above', '70')) || 70;
    
    const dispatch = useDispatch<AppDispatch>();
    const { currentEvent } = useSelector((state: RootState) => state.frontendEvents);
    const { user } = useSelector((state: RootState) => state.frontendUser);
    
    const [tickets, setTickets] = useState<{name: string, quantity: number, price: number, id?: string, _id?: string}[]>([]);
    const [includeAccommodation, setIncludeAccommodation] = useState(false);
    const [accommodationCharge, setAccommodationCharge] = useState(0);
    const [rawEventStartDate, setRawEventStartDate] = useState<string>("");
    
    const [pdfGenerationData, setPdfGenerationData] = useState<{bookingId: string, attendees: any[]} | null>(null);

    const [attendees, setAttendees] = useState<Attendee[]>([
        { id: 1, name: '', age: '', relation: '', ticketName: '', is_waiver: 'no', reason_waiver: '' }
    ]);
    const [invalidAttendeeIds, setInvalidAttendeeIds] = useState<number[]>([]);
    const [isLoaded, setIsLoaded] = useState(false);
    const [isProcessing, setIsProcessing] = useState(false);
    const [isRedirecting, setIsRedirecting] = useState(false);
    const [downloadingTxn, setDownloadingTxn] = useState<any>(null);
    const router = useRouter();

    useEffect(() => {
        const stored = sessionStorage.getItem("checkoutData");
        if (stored) {
            try {
                const data = JSON.parse(stored);
                if (data.event) {
                    let initialDate = data.event.date || "";
                    if (initialDate && initialDate.includes("T")) {
                        try {
                            const d = new Date(initialDate);
                            initialDate = d.toLocaleDateString("en-US", { year: 'numeric', month: 'long', day: 'numeric' });
                        } catch(e) {}
                    }
                    if (initialDate && data.event.startTime) {
                        initialDate += `, ${data.event.startTime}`;
                    }
                    
                    const baseTicketTotal = data.ticketTotalPrice ?? data.totalPrice ?? 0;
                    setEventDetails({
                        title: data.event.title || "Selected Event",
                        date: initialDate,
                        venue: data.event.venue || "",
                        pricePerPerson: data.totalQuantity > 0 ? (baseTicketTotal / data.totalQuantity) : 0
                    });
                    setRawEventStartDate(data.event.date || "");

                    if (data.tickets) {
                        setTickets(data.tickets);
                    }
                    const hasAccommodation = Boolean(data.includeAccommodation);
                    setIncludeAccommodation(hasAccommodation);
                    setAccommodationCharge(hasAccommodation ? (Number(data.accommodationCharges) || 0) : 0);

                    // Fetch up-to-date event data using Redux
                    if (data.event.id) {
                        dispatch(fetchFrontendEventById(data.event.id));
                    }
                }
                
                if (data.totalQuantity > 0) {
                    let loggedInUserName = "";
                    try {
                        const userStr = typeof window !== "undefined" ? localStorage.getItem("user") || sessionStorage.getItem("user") : null;
                        if (userStr) {
                            const user = JSON.parse(userStr);
                            loggedInUserName = user.name || (user.firstName ? `${user.firstName} ${user.lastName || ''}`.trim() : "");
                        }
                    } catch(e) {}

                    const initialAttendees: Attendee[] = [];
                    let idCounter = Date.now();
                    let userAssigned = false;
                    if (data.tickets && data.tickets.length > 0) {
                        data.tickets.forEach((t: any) => {
                            const accPersonGroupId = process.env.NEXT_PUBLIC_ACCOMPANYING_PERSON_GROUP_ID;
                            const tGroupIdStr = (t.groupId as any)?._id || t.groupId || "";
                            const isAccompanyingTicket = Boolean(
                                t.isAccompanying ||
                                t.name?.toLowerCase().includes('accompany') ||
                                (accPersonGroupId && tGroupIdStr && tGroupIdStr === accPersonGroupId)
                            );
                            const isPrimary = !isAccompanyingTicket;

                            for (let i = 0; i < t.quantity; i++) {
                                let prefillName = '';
                                if (!userAssigned && isPrimary) {
                                    prefillName = loggedInUserName;
                                    userAssigned = true;
                                }

                                initialAttendees.push({
                                    id: idCounter++,
                                    name: prefillName,
                                    age: '',
                                    relation: '',
                                    ticketName: t.name,
                                    isPrimary: isPrimary,
                                    is_waiver: 'no',
                                    reason_waiver: ''
                                });
                            }
                        });
                    } else {
                        for (let i = 0; i < data.totalQuantity; i++) {
                            initialAttendees.push({
                                id: idCounter++,
                                name: initialAttendees.length === 0 ? loggedInUserName : '',
                                age: '',
                                relation: '',
                                ticketName: 'Attendee Pass',
                                isPrimary: true,
                                is_waiver: 'no',
                                reason_waiver: ''
                            });
                        }
                    }
                    setAttendees(initialAttendees);
                }
            } catch (e) {
                console.error("Failed to parse checkout data", e);
            }
        }
        setIsLoaded(true);

        // Load Razorpay checkout script dynamically
        const script = document.createElement("script");
        script.src = "https://checkout.razorpay.com/v1/checkout.js";
        script.async = true;
        document.body.appendChild(script);
        
        return () => {
            if (script.parentNode) {
                script.parentNode.removeChild(script);
            }
        };
    }, [dispatch]);

    useEffect(() => {
        if (currentEvent) {
            let formattedDate = currentEvent.startDate || eventDetails.date;
            if (currentEvent.startDate) {
                try {
                    const d = new Date(currentEvent.startDate);
                    formattedDate = d.toLocaleDateString("en-US", {
                        year: 'numeric',
                        month: 'long',
                        day: 'numeric'
                    });
                    if (currentEvent.startTime) formattedDate += `, ${currentEvent.startTime}`;
                } catch(e) {}
            }

            setEventDetails(prev => ({
                ...prev,
                title: currentEvent.title || prev.title,
                date: formattedDate,
                venue: currentEvent.venueLocation || prev.venue
            }));
        }
    }, [currentEvent, eventDetails.date]);

    const handleRemoveAttendee = (id: number) => {
        if (attendees.length > 1) {
            const attendeeToRemove = attendees.find(a => a.id === id);
            setAttendees(attendees.filter(a => a.id !== id));
            
            if (attendeeToRemove && attendeeToRemove.ticketName) {
                setTickets(prev => {
                    const newTickets = [...prev];
                    const ticketIndex = newTickets.findIndex(t => t.name === attendeeToRemove.ticketName);
                    if (ticketIndex !== -1 && newTickets[ticketIndex].quantity > 0) {
                        newTickets[ticketIndex] = { ...newTickets[ticketIndex], quantity: newTickets[ticketIndex].quantity - 1 };
                    }
                    return newTickets.filter(t => t.quantity > 0);
                });
            }
        }
    };



    const handleAttendeeChange = (id: number, field: string, value: string) => {
        setAttendees(prev => prev.map(a => {
            if (a.id !== id) return a;
            if (field === 'is_waiver') {
                const isYes = value === 'yes';
                const defaultReason = isYes 
                    ? (a.isPrimary !== false ? `${agedAboveLimit} & Above` : `${underAgeLimit} OR Below`)
                    : '';
                return {
                    ...a,
                    is_waiver: value as 'yes' | 'no',
                    reason_waiver: isYes ? (a.reason_waiver || defaultReason) : ''
                };
            }
            if (field === 'age') {
                const ageNum = parseInt(value, 10);
                let isWaiver = a.is_waiver;
                let reasonWaiver = a.reason_waiver;
                if (!isNaN(ageNum)) {
                    if (a.isPrimary !== false) {
                        if (ageNum >= agedAboveLimit) {
                            isWaiver = 'yes';
                            reasonWaiver = reasonWaiver || `${agedAboveLimit} & Above`;
                        } else {
                            isWaiver = 'no';
                            reasonWaiver = '';
                        }
                    } else {
                        if (ageNum <= underAgeLimit && ageNum > 0) {
                            isWaiver = 'yes';
                            reasonWaiver = reasonWaiver || `${underAgeLimit} OR Below`;
                        } else {
                            isWaiver = 'no';
                            reasonWaiver = '';
                        }
                    }
                }
                return { ...a, age: value, is_waiver: isWaiver, reason_waiver: reasonWaiver };
            }
            return { ...a, [field]: value };
        }));

        setInvalidAttendeeIds(prev => {
            const attendee = attendees.find(a => a.id === id);
            if (!attendee) return prev;
            const updatedName = field === 'name' ? value : attendee.name;
            if (updatedName && updatedName.trim() !== '') {
                return prev.filter(invalidId => invalidId !== id);
            }
            return prev;
        });
    };

    const handleGoBack = () => {
        const stored = sessionStorage.getItem("checkoutData");
        if (stored) {
            try {
                const data = JSON.parse(stored);
                data.tickets = tickets;
                data.totalQuantity = tickets.reduce((sum, t) => sum + t.quantity, 0);
                const ticketsTotal = tickets.reduce((sum, t) => sum + (t.price * t.quantity), 0);
                const extraAccommodation = includeAccommodation ? accommodationCharge : 0;
                data.ticketTotalPrice = ticketsTotal;
                data.includeAccommodation = includeAccommodation;
                data.accommodationCharges = extraAccommodation;
                data.totalPrice = ticketsTotal + extraAccommodation;
                sessionStorage.setItem("checkoutData", JSON.stringify(data));
                
                if (data.event?.id) {
                    router.push(`/event-details/${data.event.id}`);
                    return;
                }
            } catch (e) {}
        }
        router.back();
    };

    const getTicketInfoForAttendee = React.useCallback((a: Attendee) => {
        const ticket = tickets.find(t => t.name === a.ticketName);
        const ageNum = parseInt(a.age);
        const isWaiver = a.is_waiver === 'yes';
        const isUnderAge = !a.isPrimary && isWaiver;
        const isAboveAge = a.isPrimary && isWaiver;
        const shouldShowAge = isWaiver;
        const finalPrice = isWaiver ? 0 : (ticket?.price || 0);
        const cleanBase = (a.ticketName || ticket?.name || 'Ticket').replace(/\s*\((Under|)[^)]*\)/gi, '').trim();
        const finalName = shouldShowAge && a.age 
            ? `${cleanBase} ( ${a.age} & Above)` 
            : shouldShowAge 
                ? `${cleanBase} (${a.isPrimary !== false ? `${agedAboveLimit} & Above` : `${underAgeLimit} OR Below`})` 
                : cleanBase;
        return { ticket, ageNum, isUnderAge, isAboveAge, shouldShowAge, isWaiver, finalPrice, finalName, cleanBase };
    }, [tickets, underAgeLimit, agedAboveLimit]);

    const processedTickets = React.useMemo(() => {
        if (!tickets || tickets.length === 0) return [];
        const result: {name: string, quantity: number, price: number, originalId?: any, groupId?: any, isAccompanying?: boolean}[] = [];
        
        attendees.forEach(a => {
            const info = getTicketInfoForAttendee(a);
            if (info.ticket) {
                const existing = result.find(r => r.name === info.finalName && r.price === info.finalPrice);
                if (existing) {
                    existing.quantity += 1;
                } else {
                    const accPersonGroupId = process.env.NEXT_PUBLIC_ACCOMPANYING_PERSON_GROUP_ID;
                    const tGroupIdStr = ((info.ticket as any).groupId as any)?._id || (info.ticket as any).groupId || "";
                    const isAccompanying = Boolean(
                        (accPersonGroupId && tGroupIdStr === accPersonGroupId) ||
                        info.ticket.name?.toLowerCase().includes('accompany') ||
                        !a.isPrimary
                    );

                    result.push({
                        name: info.finalName,
                        quantity: 1,
                        price: info.finalPrice,
                        originalId: info.ticket.id || (info.ticket as any)._id,
                        groupId: (info.ticket as any).groupId,
                        isAccompanying
                    });
                }
            }
        });
        return result;
    }, [attendees, tickets, getTicketInfoForAttendee]);

    const appliedAccommodationCharge = includeAccommodation ? accommodationCharge : 0;
    const ticketTotalAmount = processedTickets.length > 0 
        ? processedTickets.reduce((sum, t) => sum + (t.price * t.quantity), 0)
        : attendees.length * eventDetails.pricePerPerson;
    const totalAmount = ticketTotalAmount + appliedAccommodationCharge;

    const handleProceedToPayment = async () => {
        try {
            // Validate inputs
            const invalidIds = attendees.filter(a => !a.name || a.name.trim() === '').map(a => a.id);
            if (invalidIds.length > 0) {
                setInvalidAttendeeIds(invalidIds);
                toast.error("Please fill in the full name for all attendees.");
                const firstInvalid = attendees.find(a => a.id === invalidIds[0]);
                if (firstInvalid) {
                    document.getElementById(`attendee-name-${firstInvalid.id}`)?.focus();
                }
                return;
            }

            setIsProcessing(true);
            const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api";
            
            // 1. Fetch Keys and Logo
            const rzpKeyId = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || "rzp_test_15hVimydMvqPca";
            const rzpKeySecret = process.env.NEXT_PUBLIC_RAZORPAY_KEY_SECRET || "QnAvVHAkqSXG5attnabksu07";

            let appLogo = setting('general.logo', '/logo.png');
           
            if (appLogo) {
                const API_URL_BASE = process.env.NEXT_PUBLIC_BASE_URL+'/uploads/' || "http://localhost:3000";
                appLogo = `${API_URL_BASE}${appLogo}`;
            }

            const processBooking = async (response: any) => {
                try {
                    // 3. Prepare data for MongoDB
                    const stored = sessionStorage.getItem("checkoutData");
                    const checkoutData = stored ? JSON.parse(stored) : null;
                    
                    const paymentMethodStr = totalAmount === 0 ? "Free" : "Razorpay";
                    
                    const bookingData = {
                        eventId: checkoutData?.event?.id,
                        userId: user?.id || user?._id || null,
                        billingInfo: {
                            firstName: user?.name || "Guest",
                            email: user?.email || "",
                            phone: user?.mobile || ""
                        },
                        tickets: processedTickets.map(t => ({
                            ticketId: t.originalId,
                            ticketName: t.name,
                            price: t.price,
                            quantity: t.quantity,
                            attendees: attendees.filter(a => {
                                const info = getTicketInfoForAttendee(a);
                                return info.finalName === t.name && info.finalPrice === t.price;
                            }).map(a => ({ 
                                name: a.name, 
                                age: a.age || '', 
                                relation: a.relation || '', 
                                reason_waiver: a.reason_waiver || (a.is_waiver === 'yes' ? (a.isPrimary !== false ? `${agedAboveLimit} & Above` : `${underAgeLimit} OR Below`) : '')
                            }))
                        })),
                        totalAmount,
                        includeAccommodation: Boolean(includeAccommodation && appliedAccommodationCharge > 0),
                        accommodationCharges: appliedAccommodationCharge,
                        paymentMethod: paymentMethodStr
                    };

                    const attendeesData = attendees.map(a => {
                        const info = getTicketInfoForAttendee(a);
                        return {
                            eventId: checkoutData?.event?.id,
                            name: a.name,
                            age: a.age || '',
                            relation: a.relation || '',
                            reason_waiver: a.reason_waiver || (a.is_waiver === 'yes' ? (a.isPrimary !== false ? `${agedAboveLimit} & Above` : `${underAgeLimit} OR Below`) : ''),
                            ticketName: info.finalName,
                            ticketId: info.ticket?._id || info.ticket?.id,
                            ticketPrice: info.finalPrice,
                            ticketStatus: "Unused",
                            isPrimary: a.isPrimary !== false
                        };
                    });

                    const transactionData = {
                        description: `${eventDetails.title} Registration Fee`,
                        paymentMethod: paymentMethodStr,
                        amount: totalAmount,
                        includeAccommodation: Boolean(includeAccommodation && appliedAccommodationCharge > 0),
                        accommodationCharges: appliedAccommodationCharge,
                        userId: user?.id || user?._id || null,
                        eventId: checkoutData?.event?.id
                    };
                    
                    // Prepare temporary txn object for the invoice template
                    const provisionalTxn = {
                        id: response.razorpay_payment_id || `free_${Date.now()}`,
                        transactionRef: response.razorpay_payment_id || `free_${Date.now()}`,
                        date: dayjs().format('DD MMMM YYYY, hh:mm A'),
                        description: transactionData.description,
                        paymentMethod: transactionData.paymentMethod,
                        amount: `₹ ${totalAmount}`,
                        includeAccommodation: Boolean(includeAccommodation && appliedAccommodationCharge > 0),
                        accommodationCharges: appliedAccommodationCharge,
                        status: "Completed",
                        type: "Event Ticket",
                        eventName: eventDetails.title,
                        eventStartDate: currentEvent?.startDate || rawEventStartDate || undefined,
                        user: user,
                        tickets: processedTickets.map(t => ({
                            name: t.name || "Event Ticket",
                            quantity: t.quantity,
                            unitPrice: `₹ ${Number(t.price).toFixed(2)}`,
                            totalPrice: `₹ ${Number(t.price * t.quantity).toFixed(2)}`
                        })),
                        quantity: processedTickets.reduce((sum, t) => sum + t.quantity, 0),
                        unitPrice: `₹ ${totalAmount}`,
                    };
                    setDownloadingTxn(provisionalTxn);

                    // 4. Verify Payment and Store Data via Redux Slice
                    const verifyData = await dispatch(verifyCheckoutPayment({
                        razorpay_order_id: response.razorpay_order_id || null,
                        razorpay_payment_id: response.razorpay_payment_id || provisionalTxn.id,
                        razorpay_signature: response.razorpay_signature || null,
                        key_secret: rzpKeySecret,
                        bookingData,
                        attendeesData,
                        transactionData
                    })).unwrap();
                    
                    // If unwrap succeeds, it means verification was successful
                    if (verifyData && verifyData.success !== false) {
                        setIsRedirecting(true);
                        const bookingId = verifyData.bookingId;
                        setPdfGenerationData({ bookingId, attendees: attendeesData });
                        
                        //toast.success("Payment successful! Your invoice and ticket passes are being emailed to you.");
                        sessionStorage.removeItem("checkoutData");
                        setTimeout(() => {
                            router.push("/profile?payment_success=true");
                        }, 600);
                    } else {
                        toast.error("Payment verification failed. Please contact support.");
                        setIsProcessing(false);
                    }
                } catch (err) {
                    console.error("Verification error", err);
                    toast.error("An error occurred during verification.");
                    setIsProcessing(false);
                }
            };

            if (totalAmount === 0) {
                try {
                    const freePaymentId = `free_${Date.now()}`;
                    await processBooking({
                        razorpay_order_id: null,
                        razorpay_payment_id: freePaymentId,
                        razorpay_signature: null
                    });
                } catch (e) {
                    console.error("Failed to process free booking", e);
                    toast.error("Error processing free booking.");
                    setIsProcessing(false);
                }
                return;
            }

            // 2. Create Order via Redux Slice
            const orderData = await dispatch(createCheckoutOrder({
                amount: totalAmount,
                key_id: rzpKeyId,
                key_secret: rzpKeySecret
            })).unwrap();

            // 3. Prepare Razorpay Options
            const options = {
                key: orderData.key_id || rzpKeyId, 
                amount: orderData.order.amount,
                currency: orderData.order.currency,
                name: setting('general.title', 'AISGWB Events'),
                description: eventDetails.title,
                image: appLogo,
                order_id: orderData.order.id,
                handler: processBooking,
                prefill: {
                    name: user?.name || "",
                    email: user?.email || "",
                    contact: user?.phone || ""
                },
                theme: {
                    color: "#0d6efd"
                },
                modal: {
                    ondismiss: function() {
                        setIsProcessing(false);
                    }
                }
            };
            
            // LIVE/TEST MODE with real keys
            if (typeof (window as any).Razorpay === 'undefined') {
                throw new Error("Razorpay SDK failed to load. Please check your internet connection or disable adblockers.");
            }

            const rzp1 = new (window as any).Razorpay(options);
            rzp1.on('payment.failed', function (response: any){
                console.error("Payment failed", response.error);
                toast.error(`Payment Failed: ${response.error.description}`);
                setIsProcessing(false);
            });
            rzp1.open();
        } catch (error: any) {
            console.error(error);
            const errMsg = typeof error === 'string' ? error : error?.message || "Could not initialize payment gateway.";
            toast.error(`Payment Gateway Error: ${errMsg}`);
            setIsProcessing(false);
        }
    };

    if (!isLoaded) return null; // Avoid hydration mismatch

    return (
        <main className="container flex-grow-1 py-4 py-lg-5 mt-3 checkout-page">
            <div className="row g-4 align-items-start">
                <AttendeeList 
                    attendees={attendees} 
                    onRemoveAttendee={handleRemoveAttendee} 
                    onChangeAttendee={handleAttendeeChange} 
                    invalidAttendeeIds={invalidAttendeeIds}
                />
                
                <BookingSummary 
                    eventDetails={eventDetails} 
                    totalPersons={attendees.length}
                    tickets={processedTickets as any}
                    accommodationCharge={appliedAccommodationCharge}
                    eventStartDate={currentEvent?.startDate || rawEventStartDate || undefined}
                    totalAmount={totalAmount}
                    onProceed={handleProceedToPayment}
                    isProcessing={isProcessing}
                    onBack={handleGoBack}
                />
            </div>
            
            {downloadingTxn && (
                <div style={{ position: "absolute", left: "-9999px", top: "-9999px", width: "800px" }}>
                    <InvoiceTemplate transaction={downloadingTxn} user={user} id="checkout-invoice-template-container" />
                    
                    {pdfGenerationData && pdfGenerationData.attendees.map((att, i) => (
                        <div id={`checkout-ticket-template-${i}`} key={i}>
                            <TicketTemplate 
                                attendee={{...att, ticketName: downloadingTxn.tickets.find((t: any) => t.name.includes(att.ticketName || ''))?.name || att.ticketName}} 
                                eventDetails={{
                                    ...eventDetails,
                                    startDate: currentEvent?.startDate,
                                    endDate: currentEvent?.endDate,
                                    startTime: currentEvent?.startTime,
                                    endTime: currentEvent?.endTime,
                                }} 
                                user={user} 
                                bookingId={pdfGenerationData.bookingId} 
                                pdfMode={true}
                            />
                        </div>
                    ))}
                </div>
            )}

            {isRedirecting && (
                <div style={{
                    position: 'fixed',
                    top: 0, left: 0, right: 0, bottom: 0,
                    backgroundColor: 'rgba(255, 255, 255, 0.9)',
                    zIndex: 9999,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'center',
                    alignItems: 'center'
                }}>
                    <div className="spinner-border text-primary mb-3" style={{ width: '3rem', height: '3rem' }} role="status">
                        <span className="visually-hidden">Loading...</span>
                    </div>
                    <h4 className="fw-bold text-dark">Your booking is successful!</h4>
                    <p className="text-muted fs-5">Generating your tickets and redirecting. Please wait...</p>
                </div>
            )}
        </main>
    );
};

export default CheckoutClient;
