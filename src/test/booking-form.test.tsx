import { fireEvent, render, screen, waitFor, cleanup } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { BookingForm } from "@/components/skyrun-site";

const { submit, submitRegular, trackLead } = vi.hoisted(() => ({
  submit: vi.fn(),
  submitRegular: vi.fn(),
  trackLead: vi.fn(),
}));
vi.mock("@/lib/leads.functions", () => ({ submitRideEnquiry: submit }));
vi.mock("@/lib/regular-booking.functions", () => ({ submitRegularRide: submitRegular }));
vi.mock("@/lib/meta-pixel", () => ({ trackLead }));
vi.mock("@/components/chat-widget", () => ({ ChatWidget: () => null }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

function fill() {
  const view = render(<BookingForm />);
  const fields = {
    name: "Ava",
    email: "ava@example.com",
    phone: "+13125550100",
    service: "Airport transfer",
    pickup: "Airport",
    dropoff: "Hotel",
    date: "2099-11-06",
    timeHour: "2",
    timeMinute: "30",
    timePeriod: "PM",
    passengers: "2",
  };
  for (const [name, value] of Object.entries(fields)) {
    fireEvent.change(view.container.querySelector(`[name="${name}"]`)!, { target: { value } });
  }
  return view.container.querySelector("form")!;
}

it("preserves values and key after failure, prevents concurrent calls, and resets only after confirmation", async () => {
  let fail!: (error: Error) => void;
  submit.mockImplementationOnce(
    () =>
      new Promise((_, reject) => {
        fail = reject;
      }),
  );
  const form = fill();
  fireEvent.submit(form);
  fireEvent.submit(form);
  expect(submit).toHaveBeenCalledTimes(1);
  const first = submit.mock.calls[0]?.[0].data;
  expect(first).toMatchObject({
    pickupLocation: "Airport",
    dropoffLocation: "Hotel",
    passengerCount: 2,
    pickupTime: "14:30",
    phone: "+13125550100",
  });
  fail(new Error("private database detail"));
  await screen.findByText(/couldn’t save your request/i);
  expect(trackLead).not.toHaveBeenCalled();
  expect(screen.queryByText(/private database/)).toBeNull();
  expect(screen.getByLabelText("Full name")).toHaveValue("Ava");
  submit.mockResolvedValue({ ok: true, reference: "SKY-ENQ-000124" });
  fireEvent.submit(form);
  await screen.findByRole("heading", { name: "Your Ride Request Has Been Received" });
  expect(screen.getByRole("status")).toHaveTextContent("SKY-ENQ-000124");
  expect(trackLead).toHaveBeenCalledTimes(1);
  expect(trackLead).toHaveBeenCalledWith("SKY-ENQ-000124");
  expect(submit.mock.calls[1]?.[0].data.submissionKey).toBe(first.submissionKey);
  fireEvent.click(screen.getByRole("button", { name: "Book Another Ride" }));
  expect(screen.getByLabelText("Full name")).toHaveValue("");
  const nextForm = document.querySelector(".booking-form")!;
  fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Ava" } });
  // Other cleared fields prevent a new request until the new enquiry is complete.
  fireEvent.submit(nextForm);
  await waitFor(() => expect(submit).toHaveBeenCalledTimes(2));
  for (const [name, value] of Object.entries({
    email: "ava@example.com",
    phone: "+13125550100",
    service: "Airport transfer",
    pickup: "Airport",
    dropoff: "Hotel",
    date: "2099-11-06",
    timeHour: "2",
    timeMinute: "30",
    timePeriod: "PM",
    passengers: "2",
  })) {
    fireEvent.change(nextForm.querySelector(`[name="${name}"]`)!, { target: { value } });
  }
  fireEvent.submit(nextForm);
  await screen.findByRole("heading", { name: "Your Ride Request Has Been Received" });
  expect(submit.mock.calls[2]?.[0].data.submissionKey).not.toBe(first.submissionKey);
});

it.each([
  ["12", "AM", "00:15"],
  ["12", "PM", "12:15"],
  ["2", "PM", "14:30"],
])(
  "converts the 12-hour picker to the backend's Chicago wall-time format",
  async (hour, period, expected) => {
    submit.mockResolvedValue({ ok: true, reference: "SKY-TEST" });
    const form = fill();
    fireEvent.change(form.querySelector('[name="timeHour"]')!, { target: { value: hour } });
    fireEvent.change(form.querySelector('[name="timeMinute"]')!, {
      target: { value: expected.endsWith(":15") ? "15" : "30" },
    });
    fireEvent.change(form.querySelector('[name="timePeriod"]')!, { target: { value: period } });
    fireEvent.submit(form);
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    expect(submit.mock.calls[0]?.[0].data.pickupTime).toBe(expected);
  },
);

it("keeps regular vehicles on the approval-based regular booking endpoint", async () => {
  submitRegular.mockResolvedValue({ ok: true, reference: "RR-TEST" });
  const form = fill();
  fireEvent.change(form.querySelector('[name="vehicle"]')!, { target: { value: "Regular Sedan" } });
  fireEvent.change(form.querySelector('[name="luggageCount"]')!, {
    target: { value: "No luggage" },
  });
  fireEvent.submit(form);
  await waitFor(() => expect(submitRegular).toHaveBeenCalledTimes(1));
  expect(submitRegular.mock.calls[0]?.[0].data).toMatchObject({
    categoryCode: "regular-sedan",
    luggageDetails: "No luggage",
    pickupTime: "14:30",
  });
  expect(submit).not.toHaveBeenCalled();
});

it("retains values when the server returns no confirmation reference", async () => {
  submit.mockResolvedValue({ ok: true, reference: "" });
  fireEvent.submit(fill());
  await screen.findByText(/couldn’t save your request/i);
  expect(screen.getByLabelText("Full name")).toHaveValue("Ava");
});

it("starts a new logical enquiry with a new key after an explicit reset", async () => {
  submit.mockRejectedValue(new Error("Network failure"));
  const form = fill();
  fireEvent.submit(form);
  await screen.findByText(/couldn’t save your request/i);
  const firstKey = submit.mock.calls[0]?.[0].data.submissionKey;
  fireEvent.click(screen.getByRole("button", { name: "Start a new enquiry" }));
  expect(screen.getByLabelText("Full name")).toHaveValue("");
  const fields = {
    name: "Ava",
    email: "ava@example.com",
    phone: "+13125550100",
    service: "Airport transfer",
    pickup: "Airport",
    dropoff: "Hotel",
    date: "2099-11-06",
    timeHour: "2",
    timeMinute: "30",
    timePeriod: "PM",
    passengers: "2",
  };
  for (const [name, value] of Object.entries(fields)) {
    fireEvent.change(form.querySelector(`[name="${name}"]`)!, { target: { value } });
  }
  fireEvent.submit(form);
  await screen.findByText(/couldn’t save your request/i);
  expect(submit.mock.calls[1]?.[0].data.submissionKey).not.toBe(firstKey);
});

it("preselects a requested fleet vehicle without submitting an enquiry", () => {
  render(<BookingForm initialVehicle="Rolls-Royce Ghost" />);
  expect(screen.getByRole("combobox", { name: "Vehicle preference" })).toHaveValue(
    "Rolls-Royce Ghost",
  );
  expect(
    screen.getByRole("group", { name: "Special Fleet — availability and approval required" }),
  ).toHaveTextContent("Rolls-Royce Ghost");
  expect(submit).not.toHaveBeenCalled();
});
