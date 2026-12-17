package cinema.model;

import java.time.Instant;

public class Reservation {
    private final int seatNumber;
    private final String customer;
    private final Instant expiresAt;

    public Reservation(int seatNumber, String customer, Instant expiresAt) {
        this.seatNumber = seatNumber;
        this.customer = customer;
        this.expiresAt = expiresAt;
    }

    public int getSeatNumber() {
        return seatNumber;
    }

    public String getCustomer() {
        return customer;
    }

    public Instant getExpiresAt() {
        return expiresAt;
    }

    public boolean isExpired(Instant currentTime) {
        return !expiresAt.isAfter(currentTime);
    }
}
