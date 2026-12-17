package cinema.service;

import cinema.config.ApplicationConfig;
import cinema.model.Reservation;
import cinema.model.Session;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Instant;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;

public class ReservationService {
    private final ApplicationConfig config;
    private final Clock clock;
    private final Map<Integer, Reservation> reservations = new HashMap<>();

    public ReservationService(ApplicationConfig config) {
        this(config, Clock.systemUTC());
    }

    public ReservationService(ApplicationConfig config, Clock clock) {
        if (config == null) {
            throw new IllegalArgumentException("ApplicationConfig must not be null");
        }
        if (clock == null) {
            throw new IllegalArgumentException("Clock must not be null");
        }
        this.config = config;
        this.clock = clock;
    }

    public Reservation reserve(Session session, int seatNumber, String customer) {
        removeExpiredReservations(session);
        if (customer == null || customer.trim().isEmpty()) {
            throw new IllegalArgumentException("Customer must not be empty");
        }
        if (!session.isSeatAvailable(seatNumber)) {
            throw new IllegalArgumentException("Seat " + seatNumber + " is unavailable");
        }
        if (reservations.size() >= config.getHallCapacity()) {
            throw new IllegalArgumentException("Reservation capacity has been reached");
        }

        Instant expiresAt = clock.instant().plus(config.getReservationHoldDuration());
        Reservation reservation = new Reservation(seatNumber, customer.trim(), expiresAt);
        reservations.put(seatNumber, reservation);
        session.occupySeat(seatNumber);
        return reservation;
    }

    public boolean cancel(Session session, int seatNumber, String suppliedKey, String expectedKey) {
        if (!isCancellationAuthorized(suppliedKey, expectedKey)) {
            return false;
        }
        removeExpiredReservations(session);
        Reservation reservation = reservations.remove(seatNumber);
        if (reservation == null) {
            return false;
        }
        session.releaseSeat(seatNumber);
        return true;
    }

    public boolean isCancellationAuthorized(String suppliedKey, String expectedKey) {
        if (suppliedKey == null || expectedKey == null || expectedKey.isBlank()) {
            return false;
        }
        return MessageDigest.isEqual(suppliedKey.getBytes(StandardCharsets.UTF_8),
                expectedKey.getBytes(StandardCharsets.UTF_8));
    }

    private void removeExpiredReservations(Session session) {
        Instant currentTime = clock.instant();
        Iterator<Map.Entry<Integer, Reservation>> iterator = reservations.entrySet().iterator();
        while (iterator.hasNext()) {
            Map.Entry<Integer, Reservation> entry = iterator.next();
            if (entry.getValue().isExpired(currentTime)) {
                session.releaseSeat(entry.getKey());
                iterator.remove();
            }
        }
    }
}
