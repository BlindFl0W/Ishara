package com.ss.isharaback;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class IsharaBackApplication {

    public static void main(String[] args) {
        SpringApplication.run(IsharaBackApplication.class, args);
    }

}
