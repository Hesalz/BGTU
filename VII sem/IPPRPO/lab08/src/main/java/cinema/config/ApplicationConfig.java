package cinema.config;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.Properties;

public final class ApplicationConfig {
    private static final String CAPACITY_KEY = "cinema.hall.capacity";
    private static final String HOLD_MINUTES_KEY = "cinema.reservation.hold-minutes";

    private final int hallCapacity;
    private final Duration reservationHoldDuration;

    private ApplicationConfig(int hallCapacity, Duration reservationHoldDuration) {
        this.hallCapacity = hallCapacity;
        this.reservationHoldDuration = reservationHoldDuration;
    }

    public static ApplicationConfig load(Path file) {
        if (file == null) {
            throw new ConfigurationException("Configuration file path must be specified");
        }
        if (!Files.isRegularFile(file)) {
            throw new ConfigurationException("Configuration file does not exist: " + file);
        }

        Properties properties = new Properties();
        try (InputStream stream = Files.newInputStream(file)) {
            properties.load(stream);
        } catch (IOException exception) {
            throw new ConfigurationException("Cannot read configuration file: " + file, exception);
        }
        return fromProperties(properties);
    }

    public static ApplicationConfig fromProperties(Properties properties) {
        if (properties == null) {
            throw new ConfigurationException("Configuration properties must not be null");
        }
        int capacity = readPositiveInt(properties, CAPACITY_KEY);
        int holdMinutes = readPositiveInt(properties, HOLD_MINUTES_KEY);
        return new ApplicationConfig(capacity, Duration.ofMinutes(holdMinutes));
    }

    private static int readPositiveInt(Properties properties, String key) {
        String value = properties.getProperty(key);
        if (value == null || value.trim().isEmpty()) {
            throw new ConfigurationException("Required property is missing: " + key);
        }
        try {
            int parsed = Integer.parseInt(value.trim());
            if (parsed <= 0) {
                throw new ConfigurationException("Property " + key + " must be greater than zero");
            }
            return parsed;
        } catch (NumberFormatException exception) {
            throw new ConfigurationException("Property " + key + " must be a positive integer", exception);
        }
    }

    public int getHallCapacity() {
        return hallCapacity;
    }

    public Duration getReservationHoldDuration() {
        return reservationHoldDuration;
    }
}
