"use client";

import React, { useEffect, useMemo } from "react";
import { Col, Row } from "react-bootstrap";
import { useAppDispatch, useAppSelector } from "@/redux/hooks";
import { fetchUsers } from "@/redux/slices/admin/userSlice";
import { fetchGroups } from "@/redux/slices/admin/groupSlice";
import { fetchBookings } from "@/redux/slices/admin/bookingSlice";
import { fetchAttendees } from "@/redux/slices/admin/attendeeSlice";
import { fetchTransactions } from "@/redux/slices/admin/transactionSlice";
import EcomStats from "./EcomStats";
import { stateData, StateType } from "./data";

const DashboardStats: React.FC = () => {
  const dispatch = useAppDispatch();
  const { users, pagination: usersPagination } = useAppSelector((state) => state.users);
  const { groups } = useAppSelector((state) => state.groups);
  const { bookings } = useAppSelector((state) => state.bookings);
  const { attendees, pagination: attendeesPagination } = useAppSelector((state) => state.attendees);
  const { transactions } = useAppSelector((state) => state.transactions);

  useEffect(() => {
    dispatch(fetchUsers({ limit: 10000 }));
    dispatch(fetchGroups());
    dispatch(fetchBookings());
    dispatch(fetchAttendees({ limit: 1 }));
    dispatch(fetchTransactions());
  }, [dispatch]);

  const stats: StateType[] = useMemo(() => {
    const userGroup = groups.find((g) => g.name?.toLowerCase() === "user");
    const userGroupRecord = userGroup as unknown as { _id?: string; id?: string } | undefined;
    const registeredUserCount = userGroup
      ? users.filter((u) => {
          const rawUser = u as unknown as {
            groupId?: string | { _id?: string; id?: string };
            group?: string;
          };
          const gId =
            typeof rawUser.groupId === "object" && rawUser.groupId !== null
              ? rawUser.groupId._id || rawUser.groupId.id
              : rawUser.groupId;
          return (
            gId === userGroup.id ||
            (Boolean(userGroupRecord?._id) && gId === userGroupRecord?._id) ||
            rawUser.group?.toLowerCase() === "user"
          );
        }).length
      : (usersPagination?.total ?? users.length);

    const bookingCount = bookings.length;
    const attendeeCount = attendeesPagination?.total ?? attendees.length;

    const totalPaymentAmount = transactions.reduce((sum, txn) => {
      const status = String(txn?.status || "").toLowerCase();
      if (status === "success" || status === "completed") {
        return sum + (Number(txn?.amount) || 0);
      }
      return sum;
    }, 0);

    return [
      { ...stateData[0], value: registeredUserCount },
      { ...stateData[1], value: bookingCount },
      { ...stateData[2], value: attendeeCount },
      { ...stateData[3], value: Number(totalPaymentAmount.toFixed(2)) },
    ];
  }, [users, usersPagination, groups, bookings, attendees, attendeesPagination, transactions]);

  return (
    <Row className="row-cols-xxl-4 row-cols-md-2 row-cols-1 g-3">
      {stats.map((item) => (
        <Col key={item.title}>
          <EcomStats item={item} />
        </Col>
      ))}
    </Row>
  );
};

export default DashboardStats;
