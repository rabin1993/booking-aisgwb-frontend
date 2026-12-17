"use client";

import { Icon as IconifyIcon } from "@iconify/react";
import clsx from "clsx";
import Link from "next/link";
import { Card, CardBody } from "react-bootstrap";
import CountUp from "react-countup";
import { StateType } from "./data";

const EcomStats = ({ item }: { item: StateType }) => {
  const cardContent = (
    <Card className="h-100">
      <CardBody>
        <div className="d-flex justify-content-between align-items-center">
          <div className="avatar fs-60 avatar-img-size flex-shrink-0">
            <span
              className={clsx(
                "avatar-title rounded-circle fs-24",
                item.className,
              )}
            >
              <IconifyIcon icon={item.icon}></IconifyIcon>
            </span>
          </div>
          <div className="text-end">
            <h3 className="mb-2 fw-normal">
              {" "}
              {item?.prefix}
              <CountUp
                key={`${item.title}-${item.value}`}
                duration={0.8}
                separator=","
                decimals={Number.isInteger(item.value) ? 0 : 2}
                end={item.value}
              />
              {item?.suffix}
            </h3>
            <p className="mb-0 text-muted">
              <span>{item.title}</span>
            </p>
          </div>
        </div>
      </CardBody>
    </Card>
  );

  if (item.href) {
    return (
      <Link href={item.href} className="text-decoration-none d-block h-100">
        {cardContent}
      </Link>
    );
  }

  return cardContent;
};

export default EcomStats;
