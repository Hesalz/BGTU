package cinema;

import cinema.config.ApplicationConfig;
import cinema.config.ConfigurationException;
import org.junit.jupiter.api.Test;

import java.util.Properties;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class ApplicationConfigTest {

    @Test
    void shouldLoadPositiveConfigurationValues() {
        ApplicationConfig config = ApplicationConfig.fromProperties(properties("3", "2"));

        assertEquals(3, config.getHallCapacity());
        assertEquals(2, config.getReservationHoldDuration().toMinutes());
    }

    @Test
    void shouldRejectMissingRequiredProperty() {
        Properties properties = new Properties();
        properties.setProperty("cinema.hall.capacity", "3");

        ConfigurationException exception = assertThrows(ConfigurationException.class,
                () -> ApplicationConfig.fromProperties(properties));

        assertEquals("Required property is missing: cinema.reservation.hold-minutes",
                exception.getMessage());
    }

    @Test
    void shouldRejectNonPositiveCapacity() {
        ConfigurationException exception = assertThrows(ConfigurationException.class,
                () -> ApplicationConfig.fromProperties(properties("0", "2")));

        assertEquals("Property cinema.hall.capacity must be greater than zero",
                exception.getMessage());
    }

    @Test
    void shouldRejectNonNumericHoldDuration() {
        ConfigurationException exception = assertThrows(ConfigurationException.class,
                () -> ApplicationConfig.fromProperties(properties("3", "soon")));

        assertEquals("Property cinema.reservation.hold-minutes must be a positive integer",
                exception.getMessage());
    }

    private Properties properties(String capacity, String holdMinutes) {
        Properties properties = new Properties();
        properties.setProperty("cinema.hall.capacity", capacity);
        properties.setProperty("cinema.reservation.hold-minutes", holdMinutes);
        return properties;
    }
}
