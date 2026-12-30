import { createSlice, createAsyncThunk, PayloadAction } from '@reduxjs/toolkit';

export interface BookingAttendee {
  _id?: string;
  name: string;
  age?: string;
  date_of_birth?: string;
  relation?: string;
  ticketStatus?: string;
}

export interface BookingTicket {
  ticketId: string;
  ticketName?: string;
  price: number;
  quantity: number;
  attendees: BookingAttendee[];
}

export interface Booking {
  _id: string;
  eventId: any; // Populated Event object
  userId?: any; // Populated User object
  billingInfo: {
    firstName: string;
    lastName?: string;
    email?: string;
    phone?: string;
  };
  tickets: BookingTicket[];
  includeAccommodation?: boolean;
  accommodationCharges?: number;
  totalAmount: number;
  paymentMethod: string;
  paymentStatus: string;
  bookingStatus: string;
  cancelReason?: string;
  cancelTransactionRef?: string;
  cancelledAt?: string;
  createdAt: string;
  hasUsedTickets?: boolean;
  emailSent?: boolean;
  emailSentAt?: string;
  emailError?: string;
}

interface BookingState {
  bookings: Booking[];
  loading: boolean;
  error: string | null;
}

const initialState: BookingState = {
  bookings: [],
  loading: false,
  error: null,
};

const BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';

const getAuthHeaders = () => {
  const token =
    typeof window !== 'undefined'
      ? localStorage.getItem('token') || sessionStorage.getItem('token')
      : null;
  return {
    'Content-Type': 'application/json',
    ...(token && { Authorization: `Bearer ${token}` }),
  };
};

export const fetchBookings = createAsyncThunk('bookings/fetchBookings', async (_, { rejectWithValue }) => {
  try {
    const response = await fetch(`${BASE_URL}/admin/bookings`, { headers: getAuthHeaders() });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch bookings');
    return data.data;
  } catch (error: any) {
    return rejectWithValue(error.message);
  }
});

export const fetchBookingById = createAsyncThunk('bookings/fetchBookingById', async (id: string, { rejectWithValue }) => {
  try {
    const response = await fetch(`${BASE_URL}/admin/bookings/${id}`, { headers: getAuthHeaders() });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch booking');
    return data.data;
  } catch (error: any) {
    return rejectWithValue(error.message);
  }
});

export const createBooking = createAsyncThunk('bookings/createBooking', async (payload: Partial<Booking>, { rejectWithValue }) => {
  try {
    const response = await fetch(`${BASE_URL}/admin/bookings`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to create booking');
    return data.data;
  } catch (error: any) {
    return rejectWithValue(error.message);
  }
});

export const updateBooking = createAsyncThunk('bookings/updateBooking', async ({ id, payload }: { id: string; payload: Partial<Booking> }, { rejectWithValue }) => {
  try {
    const response = await fetch(`${BASE_URL}/admin/bookings/${id}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to update booking');
    return data.data;
  } catch (error: any) {
    return rejectWithValue(error.message);
  }
});

export const deleteBooking = createAsyncThunk('bookings/deleteBooking', async (id: string, { rejectWithValue }) => {
  try {
    const response = await fetch(`${BASE_URL}/admin/bookings/${id}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to delete booking');
    return id;
  } catch (error: any) {
    return rejectWithValue(error.message);
  }
});

export const cancelBooking = createAsyncThunk(
  'bookings/cancelBooking',
  async (
    { id, cancelReason, transactionNumber }: { id: string; cancelReason: string; transactionNumber?: string },
    { rejectWithValue }
  ) => {
    try {
      const response = await fetch(`${BASE_URL}/admin/bookings/${id}/cancel`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ cancelReason, transactionNumber }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Failed to cancel booking');
      return data.data;
    } catch (error: any) {
      return rejectWithValue(error.message);
    }
  }
);

export const resendBookingInvoice = createAsyncThunk(
  'bookings/resendBookingInvoice',
  async ({ id, pdfBase64 }: { id: string; pdfBase64?: string }, { rejectWithValue }) => {
    const endpoint = `${BASE_URL}/admin/bookings/${id}/resend-invoice`;
    const postResend = async (bodyPayload: Record<string, unknown>) => {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(bodyPayload),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Failed to resend invoice');
      return data;
    };

    try {
      const useClientPdf = Boolean(pdfBase64 && pdfBase64.length <= 750_000);
      try {
        return await postResend(useClientPdf ? { pdfBase64 } : {});
      } catch (err: any) {
        // Retry without large pdfBase64 payload if reverse proxy/network rejects body size (e.g. 413 without CORS -> Failed to fetch)
        if (useClientPdf) {
          return await postResend({});
        }
        throw err;
      }
    } catch (error: any) {
      return rejectWithValue(error?.message || 'Failed to resend invoice');
    }
  }
);

export const fetchEventAttendees = createAsyncThunk('bookings/fetchEventAttendees', async (eventId: string | undefined, { rejectWithValue }) => {
  try {
    let url = `${BASE_URL}/admin/attendees?limit=10000`;
    if (eventId) url += `&eventId=${eventId}`;
    const response = await fetch(url, { headers: getAuthHeaders() });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch attendees');
    return data.data;
  } catch (error: any) {
    return rejectWithValue(error.message);
  }
});

export const fetchUserMembership = createAsyncThunk('bookings/fetchUserMembership', async (userId: string, { rejectWithValue }) => {
  try {
    const response = await fetch(`${BASE_URL}/admin/memberships/${encodeURIComponent(userId)}`, { headers: getAuthHeaders() });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to fetch membership');
    return data;
  } catch (error: any) {
    return rejectWithValue(error.message);
  }
});

const bookingSlice = createSlice({
  name: 'bookings',
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(fetchBookings.pending, (state) => { state.loading = true; state.error = null; })
      .addCase(fetchBookings.fulfilled, (state, action: PayloadAction<Booking[]>) => {
        state.loading = false;
        state.bookings = action.payload;
      })
      .addCase(fetchBookings.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload as string;
      })
      .addCase(createBooking.fulfilled, (state, action: PayloadAction<Booking>) => {
        state.bookings.unshift(action.payload);
      })
      .addCase(updateBooking.fulfilled, (state, action: PayloadAction<Booking>) => {
        const index = state.bookings.findIndex((b) => b._id === action.payload._id);
        if (index !== -1) {
          state.bookings[index] = action.payload;
        }
      })
      .addCase(deleteBooking.fulfilled, (state, action: PayloadAction<string>) => {
        state.bookings = state.bookings.filter((b) => b._id !== action.payload);
      })
      .addCase(cancelBooking.fulfilled, (state, action: PayloadAction<Booking>) => {
        const index = state.bookings.findIndex((b) => b._id === action.payload._id);
        if (index !== -1) {
          state.bookings[index] = action.payload;
        }
      });
  },
});

export default bookingSlice.reducer;

