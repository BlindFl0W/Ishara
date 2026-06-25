package com.ss.isharaback.dto.translation;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;
import java.util.List;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class CeleryMessage<T> implements Serializable {
    private String task;
    private String id;
    private List<Object> args;
    private T kwargs;
}
